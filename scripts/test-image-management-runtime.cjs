const assert = require("node:assert/strict");
const { randomUUID,createHash } = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");
const { chromium } = require("playwright");

const base = process.env.APP_URL ||
    "http://127.0.0.1:3017";

const db = new Client({
    connectionString:process.env.DATABASE_URL,
});

const workspace = randomUUID();
const otherWorkspace = randomUUID();

const accounts = Object.fromEntries(
    ["owner","admin","member","outsider"].map(role=>[
        role,{
            id:randomUUID(),
            email:randomUUID()+"@example.invalid",
            password:randomUUID()+"Aa1!",
        }
    ])
);

let browser;

function pass(label) {
    console.log(label+": PASS");
}

function inventoryUrl(id=workspace) {
    return base+"/api/images?workspaceId="+id;
}

function previewUrl(imageId,id=workspace) {
    return base+"/api/images/preview?workspaceId="+
        id+"&imageId="+imageId;
}

async function status(response,expected,label) {
    assert.equal(
        response.status(),
        expected,
        label+" HTTP "+response.status()
    );

    pass(label);
}

async function visible(locator,label) {
    await locator.waitFor({
        state:"visible",
        timeout:15000,
    });

    pass(label);
}

async function login(account) {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(base+"/login");

    await page.locator('input[type="email"]')
        .fill(account.email);

    await page.locator('input[type="password"]')
        .fill(account.password);

    await page.locator('button[type="submit"]').click();

    await page.waitForURL("**/dashboard",{
        timeout:20000,
    });

    return {context,page};
}

async function upload(
    context,
    data,
    filename="sample.png",
    id=workspace,
    origin=base
) {
    return context.request.post(
        inventoryUrl(id),{
            headers:{Origin:origin},
            multipart:{
                file:{
                    name:filename,
                    mimeType:"image/png",
                    buffer:data,
                },
            },
        }
    );
}

async function openImages(page) {
    await page.getByRole("button",{
        name:"Images",
        exact:true,
    }).click();

    await page.getByRole("heading",{
        name:"Image library",
        exact:true,
    }).waitFor();
}

async function main() {
    await db.connect();

    try {
        const sample = await sharp({
            create:{
                width:120,
                height:80,
                channels:3,
                background:"#2563EB",
            },
        }).png().toBuffer();

        for (const account of Object.values(accounts)) {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 )
                 VALUES($1,$2,$3,'Image Acceptance')`,
                [
                    account.id,
                    account.email,
                    await bcrypt.hash(account.password,10),
                ]
            );
        }

        for (const id of [workspace,otherWorkspace]) {
            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,'Image Acceptance',$2)`,
                [id,id]
            );
        }

        for (const role of ["owner","admin","member"]) {
            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 )
                 VALUES($1,$2,$3)`,
                [workspace,accounts[role].id,role]
            );
        }

        await db.query(
            `INSERT INTO workspace_members(
                workspace_id,user_id,role
             )
             VALUES($1,$2,'owner')`,
            [otherWorkspace,accounts.outsider.id]
        );

        browser = await chromium.launch({
            headless:true,
        });

        const anonymous = await browser.newContext();

        await status(
            await anonymous.request.get(inventoryUrl()),
            401,
            "ANONYMOUS INVENTORY REJECTED"
        );

        await status(
            await upload(anonymous,sample),
            401,
            "ANONYMOUS UPLOAD REJECTED"
        );

        await status(
            await anonymous.request.get(
                previewUrl(randomUUID())
            ),
            401,
            "ANONYMOUS PREVIEW REJECTED"
        );

        const owner = await login(accounts.owner);
        const admin = await login(accounts.admin);
        const member = await login(accounts.member);
        const outsider = await login(accounts.outsider);

        pass("ALL TEST ACCOUNTS AUTHENTICATED");

        const errors = [];
        const downloads = [];

        for (const session of [
            owner,admin,member,outsider
        ]) {
            session.page.on("pageerror",error=>{
                errors.push(error.message);
            });

            session.page.on("download",download=>{
                downloads.push(download.suggestedFilename());
            });
        }

        await status(
            await outsider.context.request.get(
                inventoryUrl()
            ),
            403,
            "CROSS-WORKSPACE INVENTORY REJECTED"
        );

        await status(
            await upload(outsider.context,sample),
            403,
            "CROSS-WORKSPACE UPLOAD REJECTED"
        );

        await status(
            await upload(member.context,sample),
            403,
            "MEMBER UPLOAD REJECTED"
        );

        await status(
            await upload(
                owner.context,
                sample,
                "sample.png",
                workspace,
                "https://example.invalid"
            ),
            403,
            "CROSS-ORIGIN UPLOAD REJECTED"
        );

        await status(
            await upload(
                owner.context,
                Buffer.from("Not an image")
            ),
            400,
            "INVALID IMAGE CONTENT REJECTED"
        );

        await status(
            await upload(
                owner.context,
                sample,
                "sample.svg"
            ),
            400,
            "UNSUPPORTED IMAGE EXTENSION REJECTED"
        );

        await status(
            await upload(
                owner.context,
                sample,
                "sample.jpg"
            ),
            400,
            "IMAGE FORMAT MISMATCH REJECTED"
        );

        await status(
            await upload(
                owner.context,
                Buffer.alloc(0)
            ),
            400,
            "EMPTY IMAGE REJECTED"
        );

        await status(
            await owner.context.request.post(
                inventoryUrl(),{
                    headers:{
                        Origin:base,
                        "Content-Type":"application/json",
                    },
                    data:{filename:"sample.png"},
                }
            ),
            415,
            "INVALID REQUEST CONTENT TYPE REJECTED"
        );

        await status(
            await owner.context.request.post(
                inventoryUrl(),{
                    headers:{Origin:base},
                    multipart:{
                        file:{
                            name:"sample.png",
                            mimeType:"image/png",
                            buffer:sample,
                        },
                        unexpected:"extra field",
                    },
                }
            ),
            400,
            "UNEXPECTED MULTIPART FIELD REJECTED"
        );

        await openImages(owner.page);

        await visible(
            owner.page.getByText(
                "No images uploaded.",
                {exact:true}
            ),
            "EMPTY IMAGE INVENTORY"
        );

        await owner.page.locator("#image-file")
            .setInputFiles({
                name:"acceptance-logo.png",
                mimeType:"image/png",
                buffer:sample,
            });

        await owner.page.getByRole("button",{
            name:"Upload image",
            exact:true,
        }).click();

        await visible(
            owner.page.getByText(
                "Image uploaded successfully.",
                {exact:true}
            ),
            "BROWSER IMAGE UPLOAD"
        );

        await visible(
            owner.page.getByRole("heading",{
                name:"acceptance-logo.webp",
                exact:true,
            }),
            "NORMALIZED IMAGE INVENTORY"
        );

        const stored = await db.query(
            `SELECT * FROM image_assets
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(stored.rowCount,1);

        const asset = stored.rows[0];

        assert.equal(asset.filename,"acceptance-logo.webp");
        assert.equal(asset.content_type,"image/webp");
        assert.equal(asset.width,120);
        assert.equal(asset.height,80);
        assert.equal(asset.size_bytes,asset.image_data.length);

        pass("IMAGE DATABASE PERSISTENCE");

        assert.equal(
            (await sharp(asset.image_data).metadata()).format,
            "webp"
        );

        pass("NORMALIZED WEBP FORMAT");

        assert.equal(
            asset.sha256,
            createHash("sha256")
                .update(asset.image_data)
                .digest("hex")
        );

        pass("STORED IMAGE INTEGRITY");

        const inventory = await owner.context.request.get(
            inventoryUrl()
        );

        assert.equal(inventory.status(),200);

        const inventoryData = await inventory.json();

        assert.equal(inventoryData.images.length,1);

        assert.equal(
            Object.hasOwn(
                inventoryData.images[0],
                "image_data"
            ),
            false
        );

        pass("INVENTORY RESPONSE FIELD RESTRICTIONS");

        const thumbnail = owner.page.getByRole("img",{
            name:"acceptance-logo.webp",
            exact:true,
        });

        await thumbnail.scrollIntoViewIfNeeded();

        await owner.page.waitForFunction(()=>{
            const image = document.querySelector(
                'img[alt="acceptance-logo.webp"]'
            );

            return image &&
                image.complete &&
                image.naturalWidth===120 &&
                image.naturalHeight===80;
        });

        pass("PRIVATE THUMBNAIL RENDERING");

        await owner.page.getByRole("button",{
            name:"Preview image",
            exact:true,
        }).click();

        const preview = owner.page.getByTestId(
            "private-image-preview"
        );

        await visible(
            preview,
            "LARGE IMAGE PREVIEW CONTROL"
        );

        await owner.page.waitForFunction(()=>{
            const image = document.querySelector(
                '[data-testid="private-image-preview"] img'
            );

            return image &&
                image.complete &&
                image.naturalWidth===120 &&
                image.naturalHeight===80;
        });

        pass("LARGE IMAGE VISUAL RENDERING");

        await preview.getByRole("button",{
            name:"Close preview",
            exact:true,
        }).click();

        await preview.waitFor({state:"detached"});

        pass("CLOSE PREVIEW CONTROL");

        const response = await owner.context.request.get(
            previewUrl(asset.id)
        );

        assert.equal(response.status(),200);

        const headers = response.headers();

        assert.equal(
            headers["content-type"],
            "image/webp"
        );

        assert.match(
            headers["cache-control"],
            /no-store/
        );

        assert.equal(
            headers["x-content-type-options"],
            "nosniff"
        );

        assert.equal(
            headers["cross-origin-resource-policy"],
            "same-origin"
        );

        assert.equal(
            headers["content-disposition"],
            "inline"
        );

        assert.match(
            headers["content-security-policy"],
            /default-src 'none'/
        );

        assert.deepEqual(
            await response.body(),
            asset.image_data
        );

        pass("PRIVATE PREVIEW SECURITY HEADERS");
        pass("HTTP IMAGE CONTENT INTEGRITY");

        await status(
            await anonymous.request.get(
                previewUrl(asset.id)
            ),
            401,
            "KNOWN IMAGE ANONYMOUS ACCESS REJECTED"
        );

        await status(
            await outsider.context.request.get(
                previewUrl(asset.id)
            ),
            403,
            "CROSS-WORKSPACE PREVIEW REJECTED"
        );

        await status(
            await outsider.context.request.get(
                previewUrl(asset.id,otherWorkspace)
            ),
            404,
            "CROSS-WORKSPACE IMAGE REFERENCE REJECTED"
        );

        await status(
            await owner.context.request.get(
                previewUrl("invalid")
            ),
            400,
            "INVALID IMAGE REFERENCE REJECTED"
        );

        await status(
            await owner.context.request.get(
                previewUrl(randomUUID())
            ),
            404,
            "UNKNOWN IMAGE REJECTED"
        );

        await openImages(member.page);

        await visible(
            member.page.getByText(
                "Read-only image access.",
                {exact:true}
            ),
            "MEMBER READ-ONLY IMAGE LIBRARY"
        );

        assert.equal(
            await member.page.locator("#image-file").count(),
            0
        );

        pass("MEMBER UPLOAD CONTROL RESTRICTED");

        await status(
            await member.context.request.get(
                previewUrl(asset.id)
            ),
            200,
            "MEMBER AUTHORIZED PREVIEW"
        );

        await status(
            await upload(
                admin.context,
                sample,
                "admin-image.png"
            ),
            201,
            "ADMIN IMAGE UPLOAD"
        );

        await owner.page.reload();
        await openImages(owner.page);

        await visible(
            owner.page.getByRole("heading",{
                name:"acceptance-logo.webp",
                exact:true,
            }),
            "PERSISTENT IMAGE RELOAD"
        );

        await visible(
            owner.page.getByRole("heading",{
                name:"admin-image.webp",
                exact:true,
            }),
            "UPDATED IMAGE INVENTORY"
        );

        const altered = Buffer.from(asset.image_data);
        altered[altered.length-1]^=1;

        await db.query(
            `UPDATE image_assets SET image_data=$2
             WHERE id=$1 AND workspace_id=$3`,
            [asset.id,altered,workspace]
        );

        await status(
            await owner.context.request.get(
                previewUrl(asset.id)
            ),
            409,
            "MODIFIED IMAGE INTEGRITY REJECTED"
        );

        await db.query(
            `UPDATE image_assets SET image_data=$2
             WHERE id=$1 AND workspace_id=$3`,
            [asset.id,asset.image_data,workspace]
        );

        await status(
            await owner.context.request.get(
                previewUrl(asset.id)
            ),
            200,
            "RESTORED IMAGE INTEGRITY"
        );

        const audit = await db.query(
            `SELECT action FROM audit_events
             WHERE workspace_id=$1
               AND action='image.create'`,
            [workspace]
        );

        assert.equal(audit.rowCount,2);

        pass("IMAGE AUDIT PERSISTENCE");

        console.log("\n========== IMAGE DELETION ACCEPTANCE ==========");

        function managementUrl(id=workspace) {
            return base+"/api/images/manage?workspaceId="+id;
        }

        async function removeImage(
            context,
            imageId,
            id=workspace,
            origin=base
        ) {
            return context.request.post(
                managementUrl(id),{
                    headers:{
                        Origin:origin,
                        "Content-Type":"application/json",
                    },
                    data:{
                        action:"delete",
                        imageId,
                    },
                }
            );
        }

        await status(
            await removeImage(
                anonymous,asset.id
            ),
            401,
            "ANONYMOUS IMAGE DELETION REJECTED"
        );

        await status(
            await removeImage(
                admin.context,asset.id
            ),
            403,
            "ADMIN IMAGE DELETION REJECTED"
        );

        await status(
            await removeImage(
                member.context,asset.id
            ),
            403,
            "MEMBER IMAGE DELETION REJECTED"
        );

        await status(
            await removeImage(
                outsider.context,asset.id
            ),
            403,
            "CROSS-WORKSPACE IMAGE DELETION REJECTED"
        );

        await status(
            await removeImage(
                outsider.context,
                asset.id,
                otherWorkspace
            ),
            404,
            "CROSS-WORKSPACE IMAGE REFERENCE REJECTED"
        );

        await status(
            await removeImage(
                owner.context,
                asset.id,
                workspace,
                "https://example.invalid"
            ),
            403,
            "CROSS-ORIGIN IMAGE DELETION REJECTED"
        );

        await status(
            await removeImage(
                owner.context,"invalid"
            ),
            400,
            "INVALID DELETION REFERENCE REJECTED"
        );

        await status(
            await removeImage(
                owner.context,randomUUID()
            ),
            404,
            "UNKNOWN IMAGE DELETION REJECTED"
        );

        await status(
            await owner.context.request.post(
                managementUrl(),{
                    headers:{
                        Origin:base,
                        "Content-Type":"application/json",
                    },
                    data:{
                        action:"publish",
                        imageId:asset.id,
                    },
                }
            ),
            400,
            "UNSUPPORTED MANAGEMENT ACTION REJECTED"
        );

        await status(
            await owner.context.request.post(
                managementUrl(),{
                    headers:{
                        Origin:base,
                        "Content-Type":"application/json",
                    },
                    data:{
                        action:"delete",
                        imageId:asset.id,
                        public:true,
                    },
                }
            ),
            400,
            "UNEXPECTED MANAGEMENT FIELD REJECTED"
        );

        await openImages(admin.page);

        await visible(
            admin.page.getByRole("heading",{
                name:"acceptance-logo.webp",
                exact:true,
            }),
            "ADMIN IMAGE INVENTORY"
        );

        assert.equal(
            await admin.page.getByRole("button",{
                name:"Delete image",
                exact:true,
            }).count(),
            0
        );

        pass("ADMIN DELETE CONTROL RESTRICTED");

        assert.equal(
            await member.page.getByRole("button",{
                name:"Delete image",
                exact:true,
            }).count(),
            0
        );

        pass("MEMBER DELETE CONTROL RESTRICTED");

        const card = owner.page.locator("article").filter({
            has:owner.page.getByRole("heading",{
                name:"acceptance-logo.webp",
                exact:true,
            }),
        });

        await visible(
            card,
            "OWNER IMAGE MANAGEMENT CARD"
        );

        await card.getByRole("button",{
            name:"Delete image",
            exact:true,
        }).click();

        const confirmation =
            owner.page.getByRole("alertdialog",{
                name:"Confirm image deletion",
            });

        await visible(
            confirmation,
            "IMAGE DELETION CONFIRMATION"
        );

        assert.match(
            await confirmation.innerText(),
            /acceptance-logo\.webp/
        );

        await confirmation.getByRole("button",{
            name:"Cancel",
            exact:true,
        }).click();

        await confirmation.waitFor({
            state:"detached",
        });

        const preserved = await db.query(
            `SELECT sha256,image_data
             FROM image_assets
             WHERE id=$1 AND workspace_id=$2`,
            [asset.id,workspace]
        );

        assert.equal(preserved.rowCount,1);
        assert.equal(
            preserved.rows[0].sha256,
            asset.sha256
        );

        assert.deepEqual(
            preserved.rows[0].image_data,
            asset.image_data
        );

        pass("IMAGE DELETION CANCELLATION");
        pass("CANCELLED DELETION PRESERVES IMAGE");

        const beforeUsage = await db.query(
            `SELECT COUNT(*) AS count,
                    COALESCE(SUM(size_bytes),0) AS bytes
             FROM image_assets
             WHERE workspace_id=$1`,
            [workspace]
        );

        await card.getByRole("button",{
            name:"Preview image",
            exact:true,
        }).click();

        const activePreview =
            owner.page.getByTestId(
                "private-image-preview"
            );

        await visible(
            activePreview,
            "PRE-DELETION IMAGE PREVIEW"
        );

        await card.getByRole("button",{
            name:"Delete image",
            exact:true,
        }).click();

        await confirmation.getByRole("button",{
            name:"Confirm deletion",
            exact:true,
        }).click();

        await visible(
            owner.page.getByText(
                "Image deleted successfully.",
                {exact:true}
            ),
            "BROWSER IMAGE DELETION"
        );

        await card.waitFor({
            state:"detached",
        });

        await activePreview.waitFor({
            state:"detached",
        });

        await confirmation.waitFor({
            state:"detached",
        });

        pass("DELETED IMAGE INVENTORY REMOVAL");
        pass("DELETED IMAGE PREVIEW INVALIDATION");

        const removed = await db.query(
            `SELECT id FROM image_assets
             WHERE id=$1 AND workspace_id=$2`,
            [asset.id,workspace]
        );

        assert.equal(removed.rowCount,0);

        pass("IMAGE DELETION DATABASE PERSISTENCE");

        const afterUsage = await db.query(
            `SELECT COUNT(*) AS count,
                    COALESCE(SUM(size_bytes),0) AS bytes
             FROM image_assets
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(
            Number(afterUsage.rows[0].count),
            Number(beforeUsage.rows[0].count)-1
        );

        assert.equal(
            Number(afterUsage.rows[0].bytes),
            Number(beforeUsage.rows[0].bytes)-
                asset.size_bytes
        );

        pass("IMAGE COUNT QUOTA RECOVERY");
        pass("IMAGE BYTE QUOTA RECOVERY");

        await status(
            await owner.context.request.get(
                previewUrl(asset.id)
            ),
            404,
            "DELETED IMAGE PREVIEW REJECTED"
        );

        await status(
            await member.context.request.get(
                previewUrl(asset.id)
            ),
            404,
            "DELETED IMAGE MEMBER PREVIEW REJECTED"
        );

        await status(
            await removeImage(
                owner.context,asset.id
            ),
            404,
            "REPEATED IMAGE DELETION REJECTED"
        );

        const remaining = await db.query(
            `SELECT id,filename
             FROM image_assets
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(remaining.rowCount,1);

        assert.equal(
            remaining.rows[0].filename,
            "admin-image.webp"
        );

        pass("UNRELATED IMAGE PRESERVED");

        const deletionAudit = await db.query(
            `SELECT actor_id,metadata
             FROM audit_events
             WHERE workspace_id=$1
               AND action='image.delete'
               AND outcome='success'`,
            [workspace]
        );

        assert.equal(deletionAudit.rowCount,1);

        assert.equal(
            deletionAudit.rows[0].actor_id,
            accounts.owner.id
        );

        assert.equal(
            deletionAudit.rows[0].metadata.imageId,
            asset.id
        );

        assert.equal(
            deletionAudit.rows[0].metadata.sha256,
            asset.sha256
        );

        pass("IMAGE DELETION AUDIT PERSISTENCE");

        await owner.page.reload();
        await openImages(owner.page);

        await visible(
            owner.page.getByRole("heading",{
                name:"admin-image.webp",
                exact:true,
            }),
            "REMAINING IMAGE PERSISTENT RELOAD"
        );

        assert.equal(
            await owner.page.getByRole("heading",{
                name:"acceptance-logo.webp",
                exact:true,
            }).count(),
            0
        );

        pass("DELETION PERSISTENT RELOAD");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [accounts.owner.id]
        );

        await status(
            await removeImage(
                owner.context,
                remaining.rows[0].id
            ),
            401,
            "DISABLED OWNER DELETION REJECTED"
        );

        await db.query(
            "UPDATE users SET disabled=FALSE WHERE id=$1",
            [accounts.owner.id]
        );

        const finalImage = await db.query(
            `SELECT id FROM image_assets
             WHERE id=$1 AND workspace_id=$2`,
            [remaining.rows[0].id,workspace]
        );

        assert.equal(finalImage.rowCount,1);

        pass("REJECTED DELETION PRESERVES IMAGE");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [accounts.owner.id]
        );

        await status(
            await owner.context.request.get(
                inventoryUrl()
            ),
            401,
            "DISABLED ACCOUNT INVENTORY REJECTED"
        );

        await status(
            await owner.context.request.get(
                previewUrl(asset.id)
            ),
            401,
            "DISABLED ACCOUNT PREVIEW REJECTED"
        );

        await status(
            await upload(owner.context,sample),
            401,
            "DISABLED ACCOUNT UPLOAD REJECTED"
        );

        assert.deepEqual(errors,[]);
        assert.deepEqual(downloads,[]);

        console.log("BROWSER JAVASCRIPT ERRORS: NONE");
        console.log("UNEXPECTED DOWNLOADS: NONE");

    } finally {
        try {
            if (browser) await browser.close();
        } finally {
            try {
                const ids = [workspace,otherWorkspace];

                for (const table of [
                    "image_assets",
                    "audit_events",
                    "workspace_members",
                ]) {
                    await db.query(
                        `DELETE FROM ${table}
                         WHERE workspace_id=ANY($1::uuid[])`,
                        [ids]
                    );
                }

                await db.query(
                    `DELETE FROM workspaces
                     WHERE id=ANY($1::uuid[])`,
                    [ids]
                );

                await db.query(
                    `DELETE FROM users
                     WHERE id=ANY($1::uuid[])`,
                    [
                        Object.values(accounts)
                            .map(account=>account.id)
                    ]
                );

                pass("TEMPORARY TEST DATA CLEANUP");

            } finally {
                await db.end();
            }
        }
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});