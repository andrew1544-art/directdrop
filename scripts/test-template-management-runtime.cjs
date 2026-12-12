const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");
const { randomUUID,createHash } = require("node:crypto");

async function main() {
    const base = process.env.APP_URL;

    const db = new Client({
        connectionString:process.env.DATABASE_URL
    });

    const workspace = randomUUID();
    const otherWorkspace = randomUUID();

    const accounts = ["owner","admin","member","outsider"].map(role=>({
        id:randomUUID(),
        role,
        email:randomUUID()+"@example.invalid",
        password:randomUUID()+"!Aa9"
    }));

    const [owner,admin,member,outsider] = accounts;

    const endpoint = id =>
        base+"/api/templates?workspaceId="+id;

    const management = id =>
        base+"/api/templates/manage?workspaceId="+id;

    const preview = (id,templateId) =>
        base+"/api/templates/preview?workspaceId="+id+
        "&templateId="+templateId;

    let browser;
    const browserErrors = [];

    await db.connect();

    async function check(response,status,label) {
        assert.equal(response.status(),status,label);
        console.log(label+": PASS");
        return response;
    }

    async function visible(locator,label) {
        await locator.waitFor({
            state:"visible",
            timeout:20000
        });

        console.log(label+": PASS");
    }

    async function login(account) {
        const context = await browser.newContext();
        const page = await context.newPage();

        page.on("pageerror",error=>{
            browserErrors.push(error.message);
        });

        await page.goto(base+"/login");

        await page.locator('input[type="email"]')
            .fill(account.email);

        await page.locator('input[type="password"]')
            .fill(account.password);

        await page.locator('button[type="submit"]')
            .click();

        await page.waitForURL(
            url=>url.pathname==="/dashboard",
            {timeout:20000}
        );

        return {context,page};
    }

    async function request(context,method,url,data,origin=base) {
        return context.request.fetch(url,{
            method,
            headers:{
                "Origin":origin,
                "Content-Type":"application/json"
            },
            ...(data===undefined ? {} : {data})
        });
    }

    async function openTemplates(page) {
        await page.getByRole("button",{
            name:"Custom Templates",
            exact:true
        }).click();

        await page.getByRole("heading",{
            name:"Saved templates",
            exact:true
        }).waitFor();
    }

    async function storedTemplate(id) {
        const result = await db.query(
            `SELECT * FROM custom_templates
             WHERE workspace_id=$1 AND id=$2`,
            [workspace,id]
        );

        assert.equal(result.rowCount,1);

        return result.rows[0];
    }

    try {
        for (const account of accounts) {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 ) VALUES($1,$2,$3,$4)`,
                [
                    account.id,
                    account.email,
                    await bcrypt.hash(account.password,12),
                    "Management "+account.role
                ]
            );
        }

        for (const id of [workspace,otherWorkspace]) {
            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,$2,$3)`,
                [id,"Management Acceptance",id]
            );
        }

        for (const account of accounts) {
            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 ) VALUES($1,$2,$3)`,
                [
                    account.role==="outsider"
                        ? otherWorkspace
                        : workspace,
                    account.id,
                    account.role==="outsider"
                        ? "owner"
                        : account.role
                ]
            );
        }

        browser = await chromium.launch({
            headless:true
        });

        const anonymous = await browser.newContext();

        await check(
            await request(
                anonymous,"POST",management(workspace),
                {
                    action:"delete",
                    templateId:randomUUID()
                }
            ),
            401,
            "ANONYMOUS MANAGEMENT REJECTED"
        );

        await anonymous.close();

        const ownerSession = await login(owner);
        const adminSession = await login(admin);
        const memberSession = await login(member);
        const outsiderSession = await login(outsider);

        console.log("ALL TEST ACCOUNTS AUTHENTICATED: PASS");

        const created = await check(
            await request(
                ownerSession.context,
                "POST",endpoint(workspace),
                {
                    name:"Original acceptance template",
                    filename:"original.html",
                    html:"<h1>Original documentation</h1>"
                }
            ),
            201,
            "TEMPORARY TEMPLATE CREATION"
        );

        const template = (await created.json()).template;
        const templateId = template.id;

        const rename = {
            action:"rename",
            templateId,
            name:"Unauthorized name"
        };

        await check(
            await request(
                memberSession.context,
                "POST",management(workspace),rename
            ),
            403,
            "MEMBER MUTATION REJECTED"
        );

        await check(
            await request(
                outsiderSession.context,
                "POST",management(workspace),rename
            ),
            403,
            "CROSS-WORKSPACE MUTATION REJECTED"
        );

        await check(
            await request(
                outsiderSession.context,
                "POST",management(otherWorkspace),rename
            ),
            404,
            "CROSS-WORKSPACE TEMPLATE REFERENCE REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",management(workspace),rename,
                "https://example.invalid"
            ),
            403,
            "CROSS-ORIGIN MUTATION REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",management(workspace),
                {
                    ...rename,
                    status:"published"
                }
            ),
            400,
            "CLIENT PUBLISHING STATUS REJECTED"
        );

        await check(
            await request(
                adminSession.context,
                "POST",management(workspace),
                {
                    action:"delete",
                    templateId
                }
            ),
            403,
            "ADMIN DELETION REJECTED"
        );

        const page = ownerSession.page;

        await openTemplates(page);

        await visible(
            page.getByRole("heading",{
                name:"Original acceptance template",
                exact:true
            }),
            "OWNER TEMPLATE INVENTORY"
        );

        await page.getByRole("button",{
            name:"Rename",
            exact:true
        }).click();

        await page.locator('input[name="updatedName"]')
            .fill("Cancelled name");

        await page.getByRole("button",{
            name:"Cancel",
            exact:true
        }).click();

        assert.equal(
            (await storedTemplate(templateId)).name,
            "Original acceptance template"
        );

        console.log("RENAME CANCELLATION: PASS");

        await page.getByRole("button",{
            name:"Rename",
            exact:true
        }).click();

        await page.locator('input[name="updatedName"]')
            .fill("Renamed acceptance template");

        await page.getByRole("button",{
            name:"Save name",
            exact:true
        }).click();

        await visible(
            page.getByText(
                "Template renamed successfully.",
                {exact:true}
            ),
            "BROWSER RENAME"
        );

        await visible(
            page.getByRole("heading",{
                name:"Renamed acceptance template",
                exact:true
            }),
            "RENAMED INVENTORY"
        );

        let stored = await storedTemplate(templateId);

        assert.equal(
            stored.name,
            "Renamed acceptance template"
        );

        assert.equal(stored.sha256,template.sha256);

        console.log("RENAME DATABASE PERSISTENCE: PASS");
        console.log("ORIGINAL CONTENT HASH PRESERVED: PASS");

        await page.getByRole("button",{
            name:"Preview template",
            exact:true
        }).click();

        const iframe = page.getByTestId(
            "custom-template-preview"
        );

        await visible(
            iframe,
            "ORIGINAL TEMPLATE PREVIEW"
        );

        await page.getByRole("button",{
            name:"Replace HTML",
            exact:true
        }).click();

        await page.locator('input[name="replacement"]')
            .setInputFiles({
                name:"invalid.html",
                mimeType:"text/html",
                buffer:Buffer.from(
                    "<script>alert(1)</script>"
                )
            });

        await page.getByRole("button",{
            name:"Confirm replacement",
            exact:true
        }).click();

        await visible(
            page.getByRole("alert").filter({
                hasText:"Invalid replacement HTML."
            }),
            "INVALID REPLACEMENT REJECTED"
        );

        stored = await storedTemplate(templateId);

        assert.equal(stored.sha256,template.sha256);

        console.log("FAILED REPLACEMENT PRESERVES CONTENT: PASS");

        await page.locator('input[name="updatedName"]')
            .fill("Updated acceptance template");

        await page.locator('input[name="replacement"]')
            .setInputFiles({
                name:"updated.html",
                mimeType:"text/html",
                buffer:Buffer.from(
                    '<h1 style="color:#FF6600">Updated documentation</h1>'+
                    '<script>alert(1)</script>'
                )
            });

        await page.getByRole("button",{
            name:"Confirm replacement",
            exact:true
        }).click();

        await visible(
            page.getByText(
                "Template HTML replaced successfully.",
                {exact:true}
            ),
            "BROWSER HTML REPLACEMENT"
        );

        await iframe.waitFor({
            state:"detached"
        });

        console.log("STALE PREVIEW INVALIDATED: PASS");

        await visible(
            page.getByRole("heading",{
                name:"Updated acceptance template",
                exact:true
            }),
            "UPDATED TEMPLATE INVENTORY"
        );

        stored = await storedTemplate(templateId);

        assert.equal(stored.id,templateId);
        assert.equal(stored.status,"draft");
        assert.equal(stored.filename,"updated.html");
        assert.equal(stored.sanitized,true);

        assert.notEqual(stored.sha256,template.sha256);

        assert.ok(
            stored.sanitized_html.includes(
                "Updated documentation"
            )
        );

        assert.ok(
            !stored.sanitized_html.includes("<script")
        );

        assert.equal(
            stored.sha256,
            createHash("sha256")
                .update(stored.sanitized_html,"utf8")
                .digest("hex")
        );

        console.log("REPLACEMENT DATABASE PERSISTENCE: PASS");
        console.log("TEMPLATE ID PRESERVED: PASS");
        console.log("REPLACEMENT SANITIZATION: PASS");
        console.log("REPLACEMENT CONTENT HASH: PASS");

        await page.getByRole("button",{
            name:"Preview template",
            exact:true
        }).click();

        const frame = page.frameLocator(
            '[data-testid="custom-template-preview"]'
        );

        await visible(
            frame.getByRole("heading",{
                name:"Updated documentation",
                exact:true
            }),
            "UPDATED HTML VISUAL PREVIEW"
        );

        assert.equal(
            await frame.locator("script").count(),0
        );

        await page.getByRole("button",{
            name:"Close preview",
            exact:true
        }).click();

        await openTemplates(adminSession.page);

        await visible(
            adminSession.page.getByRole("button",{
                name:"Rename",
                exact:true
            }),
            "ADMIN RENAME CONTROL"
        );

        assert.equal(
            await adminSession.page.getByRole("button",{
                name:"Delete template",
                exact:true
            }).count(),
            0
        );

        console.log("ADMIN DELETE CONTROL RESTRICTED: PASS");

        await adminSession.page.getByRole("button",{
            name:"Rename",
            exact:true
        }).click();

        await adminSession.page.locator(
            'input[name="updatedName"]'
        ).fill("Administrator edited template");

        await adminSession.page.getByRole("button",{
            name:"Save name",
            exact:true
        }).click();

        await visible(
            adminSession.page.getByText(
                "Template renamed successfully.",
                {exact:true}
            ),
            "ADMIN BROWSER EDIT"
        );

        assert.equal(
            (await storedTemplate(templateId)).name,
            "Administrator edited template"
        );

        await openTemplates(memberSession.page);

        await visible(
            memberSession.page.getByRole("heading",{
                name:"Administrator edited template",
                exact:true
            }),
            "MEMBER READ-ONLY INVENTORY"
        );

        for (const name of [
            "Rename",
            "Replace HTML",
            "Delete template"
        ]) {
            assert.equal(
                await memberSession.page.getByRole("button",{
                    name,
                    exact:true
                }).count(),
                0
            );
        }

        console.log("MEMBER MANAGEMENT CONTROLS RESTRICTED: PASS");

        await page.reload();
        await openTemplates(page);

        await visible(
            page.getByRole("heading",{
                name:"Administrator edited template",
                exact:true
            }),
            "PERSISTENT EDIT RELOAD"
        );

        await page.getByRole("button",{
            name:"Delete template",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Confirm template deletion",
                exact:true
            }),
            "DELETION CONFIRMATION"
        );

        await page.getByRole("button",{
            name:"Cancel",
            exact:true
        }).click();

        await storedTemplate(templateId);

        console.log("DELETION CANCELLATION: PASS");

        await page.getByRole("button",{
            name:"Delete template",
            exact:true
        }).click();

        await page.getByRole("button",{
            name:"Confirm deletion",
            exact:true
        }).click();

        await visible(
            page.getByText(
                "Template deleted successfully.",
                {exact:true}
            ),
            "BROWSER TEMPLATE DELETION"
        );

        await visible(
            page.getByText(
                "No custom templates imported.",
                {exact:true}
            ),
            "DELETED TEMPLATE INVENTORY"
        );

        const deleted = await db.query(
            "SELECT id FROM custom_templates WHERE id=$1",
            [templateId]
        );

        assert.equal(deleted.rowCount,0);

        console.log("DELETION DATABASE PERSISTENCE: PASS");

        await check(
            await request(
                ownerSession.context,
                "GET",preview(workspace,templateId)
            ),
            404,
            "DELETED TEMPLATE PREVIEW REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",management(workspace),
                {
                    action:"delete",
                    templateId
                }
            ),
            404,
            "REPEATED DELETION REJECTED"
        );

        const audit = await db.query(
            `SELECT action FROM audit_events
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.deepEqual(
            audit.rows.map(row=>row.action).sort(),
            [
                "template.import",
                "template.rename",
                "template.replace",
                "template.rename",
                "template.delete"
            ].sort()
        );

        console.log("MANAGEMENT AUDIT PERSISTENCE: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [owner.id]
        );

        await check(
            await request(
                ownerSession.context,
                "POST",management(workspace),rename
            ),
            401,
            "DISABLED ACCOUNT MUTATION REJECTED"
        );

        assert.deepEqual(browserErrors,[]);

        console.log("BROWSER JAVASCRIPT ERRORS: NONE");

    } finally {
        if (browser) await browser.close();

        try {
            const ids = [workspace,otherWorkspace];

            for (const table of [
                "custom_templates",
                "audit_events",
                "workspace_members"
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
                [accounts.map(account=>account.id)]
            );

            console.log("TEMPORARY TEST DATA CLEANUP: PASS");

        } finally {
            await db.end();
        }
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});