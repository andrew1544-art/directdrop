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
            password:randomUUID(),
        },
    ])
);

const themeId = randomUUID();
const templateId = randomUUID();
const logoId = randomUUID();
const otherThemeId = randomUUID();

let browser;

const browserErrors = [];
const downloads = [];
const externalRequests = [];

function pass(label) {
    console.log(label+": PASS");
}

async function visible(locator,label) {
    await locator.waitFor({
        state:"visible",
        timeout:15000,
    });

    pass(label);
}

async function status(response,expected,label) {
    assert.equal(
        response.status(),
        expected,
        label+": "+await response.text()
    );

    pass(label);
}

function url(path,id=workspace) {
    return base+path+"?workspaceId="+id;
}

async function request(
    context,method,path,data,
    id=workspace,origin=base
) {
    return context.request.fetch(
        url(path,id),{
            method,
            headers:{
                Origin:origin,
                "Content-Type":"application/json",
            },
            ...(data===undefined ? {} : {data}),
        }
    );
}

async function login(role) {
    const account = accounts[role];

    const context = await browser.newContext();

    const page = await context.newPage();

    page.on("pageerror",error=>{
        browserErrors.push(error.message);
    });

    page.on("download",download=>{
        downloads.push(download.suggestedFilename());
    });

    page.on("request",request=>{
        const target=request.url();

        if (
            /^https?:/.test(target) &&
            new URL(target).origin!==base
        ) {
            externalRequests.push(target);
        }
    });

    await page.goto(base+"/login");

    await page.locator('input[type="email"]')
        .fill(account.email);

    await page.locator('input[type="password"]')
        .fill(account.password);

    await page.locator('button[type="submit"]')
        .click();

    await page.waitForURL("**/dashboard",{
        timeout:15000,
    });

    return {context,page};
}

async function openDesigns(page) {
    await page.getByRole("button",{
        name:"Landing Designs",
        exact:true,
    }).click();

    await page.getByRole("heading",{
        name:"Landing-page designs",
        exact:true,
    }).waitFor();
}

function card(page,name) {
    return page.locator("article").filter({
        has:page.getByRole("heading",{
            name,
            exact:true,
        }),
    });
}

async function main() {
    await db.connect();

    try {
        for (const account of Object.values(accounts)) {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 )
                 VALUES($1,$2,$3,'Design Acceptance')`,
                [
                    account.id,
                    account.email,
                    await bcrypt.hash(account.password,10),
                ]
            );
        }

        for (const id of [
            workspace,otherWorkspace
        ]) {
            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,'Design Runtime',$2)`,
                [id,id]
            );
        }

        for (const role of [
            "owner","admin","member","outsider"
        ]) {
            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 )
                 VALUES($1,$2,$3)`,
                [
                    role==="outsider"
                        ? otherWorkspace
                        : workspace,
                    accounts[role].id,
                    role==="outsider"
                        ? "owner"
                        : role,
                ]
            );
        }

        const config = {
            brandName:"Documentation Studio",
            heading:"Product documentation",
            description:"Review the example document.",
            backgroundColor:"#102030",
            surfaceColor:"#203040",
            textColor:"#FFFFFF",
            primaryColor:"#EA580C",
            buttonTextColor:"#FFFFFF",
            layout:"split",
            borderRadius:16,
            buttonLabel:"Download document",
        };

        for (const [id,ws] of [
            [themeId,workspace],
            [otherThemeId,otherWorkspace],
        ]) {
            await db.query(
                `INSERT INTO themes(
                    id,workspace_id,name,config
                 )
                 VALUES(
                    $1,$2,'Acceptance Theme',$3
                 )`,
                [id,ws,JSON.stringify(config)]
            );
        }

        const html =
            '<main><h1 style="color:#EA580C">' +
            'Custom documentation</h1>' +
            '<p>Example documentation content.</p></main>';

        await db.query(
            `INSERT INTO custom_templates(
                id,workspace_id,created_by,
                name,filename,sanitized_html,
                sha256,size_bytes,sanitized
             )
             VALUES(
                $1,$2,$3,
                'Acceptance Template','sample.html',
                $4,$5,$6,FALSE
             )`,
            [
                templateId,
                workspace,
                accounts.owner.id,
                html,
                createHash("sha256")
                    .update(html).digest("hex"),
                Buffer.byteLength(html),
            ]
        );

        const image = await sharp({
            create:{
                width:120,
                height:80,
                channels:3,
                background:"#2563EB",
            },
        }).webp().toBuffer();

        await db.query(
            `INSERT INTO image_assets(
                id,workspace_id,created_by,
                filename,content_type,image_data,
                width,height,size_bytes,sha256
             )
             VALUES(
                $1,$2,$3,
                'acceptance-logo.webp','image/webp',
                $4,120,80,$5,$6
             )`,
            [
                logoId,
                workspace,
                accounts.owner.id,
                image,
                image.length,
                createHash("sha256")
                    .update(image).digest("hex"),
            ]
        );

        pass("TEMPORARY DESIGN RESOURCES");

        browser = await chromium.launch({
            headless:true,
        });

        const anonymous = await browser.newContext();

        const input = {
            name:"Theme Acceptance Design",
            designType:"theme",
            themeId,
            logoImageId:logoId,
        };

        await status(
            await request(
                anonymous,"GET","/api/designs"
            ),
            401,
            "ANONYMOUS DESIGN INVENTORY REJECTED"
        );

        await status(
            await request(
                anonymous,"POST","/api/designs",input
            ),
            401,
            "ANONYMOUS DESIGN CREATION REJECTED"
        );

        const owner = await login("owner");
        const admin = await login("admin");
        const member = await login("member");
        const outsider = await login("outsider");

        pass("ALL TEST ACCOUNTS AUTHENTICATED");

        await status(
            await request(
                outsider.context,"GET","/api/designs"
            ),
            403,
            "CROSS-WORKSPACE INVENTORY REJECTED"
        );

        await status(
            await request(
                member.context,"POST",
                "/api/designs",input
            ),
            403,
            "MEMBER DESIGN CREATION REJECTED"
        );

        await status(
            await request(
                owner.context,"POST",
                "/api/designs",input,
                workspace,"https://example.invalid"
            ),
            403,
            "CROSS-ORIGIN DESIGN CREATION REJECTED"
        );

        await status(
            await request(
                owner.context,"POST",
                "/api/designs",{
                    ...input,
                    status:"published",
                }
            ),
            400,
            "CLIENT PUBLICATION STATE REJECTED"
        );

        await status(
            await request(
                owner.context,"POST",
                "/api/designs",{
                    ...input,
                    themeId:otherThemeId,
                }
            ),
            404,
            "CROSS-WORKSPACE THEME REJECTED"
        );

        await openDesigns(owner.page);

        await visible(
            owner.page.getByText(
                "No landing-page designs saved.",
                {exact:true}
            ),
            "EMPTY DESIGN INVENTORY"
        );

        await owner.page.locator("#design-name")
            .fill(input.name);

        await owner.page.locator("#design-theme")
            .selectOption(themeId);

        await owner.page.locator("#design-logo")
            .selectOption(logoId);

        const composition =
            owner.page.getByTestId(
                "design-composition"
            );

        await visible(
            composition.getByText(
                input.name,{exact:true}
            ),
            "LIVE DESIGN NAME"
        );

        await visible(
            composition.getByRole("img",{
                name:"Selected design logo",
            }),
            "LIVE LOGO SELECTION"
        );

        await owner.page.getByRole("button",{
            name:"Save design",
            exact:true,
        }).click();

        await visible(
            owner.page.getByText(
                "Design created successfully.",
                {exact:true}
            ),
            "BROWSER DESIGN CREATION"
        );

        const themeCard = card(
            owner.page,input.name
        );

        await visible(
            themeCard,
            "SAVED DESIGN INVENTORY"
        );

        const stored = await db.query(
            `SELECT * FROM landing_designs
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(stored.rowCount,1);

        const design = stored.rows[0];

        assert.equal(design.theme_id,themeId);
        assert.equal(design.logo_image_id,logoId);
        assert.equal(design.status,"draft");

        pass("DESIGN DATABASE PERSISTENCE");

        await themeCard.getByRole("button",{
            name:"Preview design",
            exact:true,
        }).click();

        const preview = owner.page.getByTestId(
            "rendered-design-preview"
        );

        const renderedTheme = preview.getByTestId(
            "rendered-theme"
        );

        await visible(
            renderedTheme,
            "RENDERED THEME PREVIEW"
        );

        await visible(
            renderedTheme.getByRole("heading",{
                name:config.heading,
                exact:true,
            }),
            "THEME HEADING RENDERING"
        );

        assert.equal(
            await renderedTheme.evaluate(element=>
                getComputedStyle(element).backgroundColor
            ),
            "rgb(16, 32, 48)"
        );

        pass("THEME BACKGROUND COLOR RENDERING");

        const logo = renderedTheme.getByRole("img",{
            name:"Assigned design logo",
        });

        await logo.waitFor({state:"visible"});

        await owner.page.waitForFunction(()=>{
            const element = document.querySelector(
                '[data-testid="rendered-theme"] img'
            );

            return element &&
                element.naturalWidth===120 &&
                element.naturalHeight===80;
        });

        pass("RENDERED PRIVATE LOGO");

        assert.equal(
            await renderedTheme.getByRole("button",{
                name:config.buttonLabel,
                exact:true,
            }).isDisabled(),
            true
        );

        pass("THEME PREVIEW DOWNLOAD DISABLED");

        await preview.getByRole("button",{
            name:"Close preview",
            exact:true,
        }).click();

        await preview.waitFor({
            state:"detached",
        });

        pass("CLOSE DESIGN PREVIEW");

        await status(
            await request(
                owner.context,"POST",
                "/api/images/manage",{
                    action:"delete",
                    imageId:logoId,
                }
            ),
            409,
            "ASSIGNED LOGO HTTP CONFLICT"
        );

        await status(
            await request(
                admin.context,"PATCH",
                "/api/designs",{
                    action:"delete",
                    designId:design.id,
                }
            ),
            403,
            "ADMIN DESIGN DELETION REJECTED"
        );

        await status(
            await request(
                member.context,"PATCH",
                "/api/designs",{
                    action:"update",
                    designId:design.id,
                    design:input,
                }
            ),
            403,
            "MEMBER DESIGN EDITING REJECTED"
        );

        await themeCard.getByRole("button",{
            name:"Edit design",
            exact:true,
        }).click();

        await owner.page.locator("#design-name")
            .fill("Custom Acceptance Design");

        await owner.page.locator("#design-type")
            .selectOption("custom");

        await owner.page.locator("#design-template")
            .selectOption(templateId);

        await owner.page.getByRole("button",{
            name:"Save changes",
            exact:true,
        }).click();

        await visible(
            owner.page.getByText(
                "Design updated successfully.",
                {exact:true}
            ),
            "BROWSER CUSTOM DESIGN UPDATE"
        );

        const customCard = card(
            owner.page,"Custom Acceptance Design"
        );

        await visible(
            customCard,
            "UPDATED DESIGN INVENTORY"
        );

        await customCard.getByRole("button",{
            name:"Preview design",
            exact:true,
        }).click();

        const frame = owner.page.getByTestId(
            "rendered-custom-design"
        );

        await visible(
            frame,
            "RENDERED CUSTOM HTML PREVIEW"
        );

        assert.equal(
            await frame.getAttribute("sandbox"),
            ""
        );

        assert.equal(
            await frame.getAttribute("referrerpolicy"),
            "no-referrer"
        );

        const srcDoc =
            await frame.getAttribute("srcdoc");

        assert.ok(srcDoc.includes("script-src 'none'"));
        assert.ok(srcDoc.includes("connect-src 'none'"));
        assert.ok(srcDoc.includes("form-action 'none'"));

        pass("CUSTOM PREVIEW SANDBOX");
        pass("CUSTOM PREVIEW CSP");

        const frameContent =
            owner.page.frameLocator(
                '[data-testid="rendered-custom-design"]'
            );

        await visible(
            frameContent.getByRole("heading",{
                name:"Custom documentation",
                exact:true,
            }),
            "CUSTOM HTML VISUAL RENDERING"
        );

        assert.equal(
            await frameContent.locator("h1")
                .evaluate(element=>
                    getComputedStyle(element).color
                ),
            "rgb(234, 88, 12)"
        );

        pass("CUSTOM HTML INLINE STYLE RENDERING");

        assert.equal(
            await preview.getByRole("button",{
                name:"Download file",
                exact:true,
            }).isDisabled(),
            true
        );

        pass("CUSTOM PREVIEW DOWNLOAD DISABLED");

        await status(
            await request(
                owner.context,"POST",
                "/api/templates/manage",{
                    action:"delete",
                    templateId,
                }
            ),
            409,
            "ASSIGNED TEMPLATE HTTP CONFLICT"
        );

        await openDesigns(member.page);

        await visible(
            member.page.getByText(
                "Read-only design access.",
                {exact:true}
            ),
            "MEMBER READ-ONLY DESIGN DASHBOARD"
        );

        assert.equal(
            await member.page.getByRole("button",{
                name:"Edit design",
                exact:true,
            }).count(),
            0
        );

        assert.equal(
            await member.page.getByRole("button",{
                name:"Delete design",
                exact:true,
            }).count(),
            0
        );

        pass("MEMBER MUTATION CONTROLS RESTRICTED");

        const memberCard = card(
            member.page,"Custom Acceptance Design"
        );

        await memberCard.getByRole("button",{
            name:"Preview design",
            exact:true,
        }).click();

        await visible(
            member.page.getByTestId(
                "rendered-custom-design"
            ),
            "MEMBER AUTHORIZED DESIGN PREVIEW"
        );

        await openDesigns(admin.page);

        const adminCard = card(
            admin.page,"Custom Acceptance Design"
        );

        await adminCard.getByRole("button",{
            name:"Edit design",
            exact:true,
        }).click();

        await admin.page.locator("#design-logo")
            .selectOption("");

        await admin.page.getByRole("button",{
            name:"Save changes",
            exact:true,
        }).click();

        await visible(
            admin.page.getByText(
                "Design updated successfully.",
                {exact:true}
            ),
            "ADMIN LOGO DETACHMENT"
        );

        const detached = await db.query(
            `SELECT logo_image_id,template_id
             FROM landing_designs WHERE id=$1`,
            [design.id]
        );

        assert.equal(
            detached.rows[0].logo_image_id,null
        );

        assert.equal(
            detached.rows[0].template_id,templateId
        );

        pass("LOGO DETACHMENT PERSISTENCE");

        await owner.page.reload();
        await openDesigns(owner.page);

        const persistedCard = card(
            owner.page,"Custom Acceptance Design"
        );

        await visible(
            persistedCard.getByText(
                "Logo: Not assigned",
                {exact:true}
            ),
            "PERSISTENT DESIGN RELOAD"
        );

        await persistedCard.getByRole("button",{
            name:"Delete design",
            exact:true,
        }).click();

        const confirmation =
            owner.page.getByRole("alertdialog",{
                name:"Confirm design deletion",
            });

        await visible(
            confirmation,
            "DESIGN DELETION CONFIRMATION"
        );

        await confirmation.getByRole("button",{
            name:"Cancel",
            exact:true,
        }).click();

        await confirmation.waitFor({
            state:"detached",
        });

        await visible(
            persistedCard,
            "DESIGN DELETION CANCELLATION"
        );

        await persistedCard.getByRole("button",{
            name:"Delete design",
            exact:true,
        }).click();

        await confirmation.getByRole("button",{
            name:"Confirm deletion",
            exact:true,
        }).click();

        await visible(
            owner.page.getByText(
                "Design deleted successfully.",
                {exact:true}
            ),
            "BROWSER DESIGN DELETION"
        );

        await persistedCard.waitFor({
            state:"detached",
        });

        const removed = await db.query(
            "SELECT id FROM landing_designs WHERE id=$1",
            [design.id]
        );

        assert.equal(removed.rowCount,0);

        pass("DESIGN DELETION PERSISTENCE");

        for (const [table,id] of [
            ["themes",themeId],
            ["custom_templates",templateId],
            ["image_assets",logoId],
        ]) {
            const resource = await db.query(
                `SELECT id FROM ${table} WHERE id=$1`,
                [id]
            );

            assert.equal(resource.rowCount,1);
        }

        pass("UNDERLYING DESIGN RESOURCES PRESERVED");

        const audit = await db.query(
            `SELECT action FROM audit_events
             WHERE workspace_id=$1
               AND action LIKE 'design.%'
             ORDER BY created_at`,
            [workspace]
        );

        assert.deepEqual(
            audit.rows.map(row=>row.action),
            [
                "design.create",
                "design.update",
                "design.update",
                "design.delete",
            ]
        );

        pass("DESIGN AUDIT PERSISTENCE");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [accounts.owner.id]
        );

        await status(
            await request(
                owner.context,"GET","/api/designs"
            ),
            401,
            "DISABLED OWNER INVENTORY REJECTED"
        );

        await status(
            await request(
                owner.context,"POST",
                "/api/designs",input
            ),
            401,
            "DISABLED OWNER MUTATION REJECTED"
        );

        assert.deepEqual(browserErrors,[]);
        assert.deepEqual(downloads,[]);
        assert.deepEqual(externalRequests,[]);

        console.log("BROWSER JAVASCRIPT ERRORS: NONE");
        console.log("UNEXPECTED DOWNLOADS: NONE");
        console.log("EXTERNAL PREVIEW REQUESTS: NONE");

    } finally {
        try {
            if (browser) await browser.close();

            const ids=[workspace,otherWorkspace];

            for (const table of [
                "landing_designs",
                "image_assets",
                "custom_templates",
                "themes",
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
                "DELETE FROM workspaces WHERE id=ANY($1::uuid[])",
                [ids]
            );

            await db.query(
                "DELETE FROM users WHERE id=ANY($1::uuid[])",
                [Object.values(accounts).map(a=>a.id)]
            );

            pass("TEMPORARY TEST DATA CLEANUP");

        } finally {
            await db.end();
        }
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});