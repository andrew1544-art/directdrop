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

    const input = {
        name:"Template Runtime Acceptance",
        filename:"landing.html",
        html:`<main>
            <h1 style="color:#FF6600">Documentation portal</h1>
            <p>Example product documentation.</p>
            <script>window.previewExecuted=true;</script>
            <img src="https://example.invalid/image.png">
            <form><input type="password"></form>
        </main>`
    };

    const endpoint = id =>
        base+"/api/templates?workspaceId="+id;

    const previewEndpoint = (id,templateId) =>
        base+"/api/templates/preview?workspaceId="+id+
        "&templateId="+templateId;

    let browser;
    const browserErrors = [];
    const externalRequests = [];
    const downloads = [];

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

        page.on("download",download=>{
            downloads.push(download.suggestedFilename());
        });

        page.on("request",request=>{
            const url = request.url();

            if (
                /^https?:\/\//i.test(url) &&
                new URL(url).origin !== base
            ) {
                externalRequests.push(url);
            }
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
                    "Template "+account.role
                ]
            );
        }

        for (const id of [workspace,otherWorkspace]) {
            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,$2,$3)`,
                [id,"Template Acceptance",id]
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
                anonymous,"GET",endpoint(workspace)
            ),
            401,
            "ANONYMOUS INVENTORY REJECTED"
        );

        await check(
            await request(
                anonymous,"POST",endpoint(workspace),input
            ),
            401,
            "ANONYMOUS IMPORT REJECTED"
        );

        await check(
            await request(
                anonymous,"GET",
                previewEndpoint(workspace,randomUUID())
            ),
            401,
            "ANONYMOUS PREVIEW REJECTED"
        );

        await anonymous.close();

        const ownerSession = await login(owner);
        const adminSession = await login(admin);
        const memberSession = await login(member);
        const outsiderSession = await login(outsider);

        console.log("ALL TEST ACCOUNTS AUTHENTICATED: PASS");

        await check(
            await request(
                outsiderSession.context,
                "GET",endpoint(workspace)
            ),
            403,
            "CROSS-WORKSPACE INVENTORY REJECTED"
        );

        await check(
            await request(
                outsiderSession.context,
                "POST",endpoint(workspace),input
            ),
            403,
            "CROSS-WORKSPACE IMPORT REJECTED"
        );

        await check(
            await request(
                memberSession.context,
                "POST",endpoint(workspace),input
            ),
            403,
            "MEMBER IMPORT REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",endpoint(workspace),input,
                "https://example.invalid"
            ),
            403,
            "CROSS-ORIGIN IMPORT REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",endpoint(workspace),
                {...input,filename:"invalid.exe"}
            ),
            400,
            "INVALID FILE EXTENSION REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",endpoint(workspace),
                {...input,status:"published"}
            ),
            400,
            "CLIENT PUBLISHING STATUS REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",endpoint(workspace),
                {...input,html:"<script>alert(1)</script>"}
            ),
            400,
            "SCRIPT-ONLY TEMPLATE REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "POST",endpoint(workspace),
                {...input,html:"a".repeat(262145)}
            ),
            400,
            "OVERSIZED TEMPLATE REJECTED"
        );

        await check(
            await ownerSession.context.request.post(
                endpoint(workspace),{
                    headers:{
                        "Origin":base,
                        "Content-Type":"application/json"
                    },
                    data:"{invalid"
                }
            ),
            400,
            "MALFORMED JSON REJECTED"
        );

        const page = ownerSession.page;

        await page.getByRole("button",{
            name:"Custom Templates",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Custom templates",
                exact:true
            }),
            "CUSTOM TEMPLATE NAVIGATION"
        );

        await visible(
            page.getByText(
                "No custom templates imported.",
                {exact:true}
            ),
            "EMPTY TEMPLATE INVENTORY"
        );

        await page.locator("#template-name")
            .fill(input.name);

        await page.locator("#template-file")
            .setInputFiles({
                name:input.filename,
                mimeType:"text/html",
                buffer:Buffer.from(input.html,"utf8")
            });

        await page.getByRole("button",{
            name:"Import template",
            exact:true
        }).click();

        await visible(
            page.getByText(
                "Template imported. Unsupported content was removed.",
                {exact:true}
            ),
            "BROWSER HTML IMPORT"
        );

        await visible(
            page.getByRole("heading",{
                name:input.name,
                exact:true
            }),
            "SAVED TEMPLATE INVENTORY"
        );

        const stored = await db.query(
            `SELECT * FROM custom_templates
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(stored.rowCount,1);

        const template = stored.rows[0];
        const templateId = template.id;

        assert.equal(template.status,"draft");
        assert.equal(template.sanitized,true);

        assert.ok(
            template.sanitized_html.includes(
                "Documentation portal"
            )
        );

        for (const forbidden of [
            "<script",
            "<img",
            "<form",
            "<input",
            "previewExecuted",
            "https://example.invalid"
        ]) {
            assert.ok(
                !template.sanitized_html.includes(forbidden),
                forbidden
            );
        }

        assert.equal(
            template.sha256,
            createHash("sha256")
                .update(template.sanitized_html,"utf8")
                .digest("hex")
        );

        assert.equal(
            template.size_bytes,
            Buffer.byteLength(
                template.sanitized_html,"utf8"
            )
        );

        console.log("SANITIZED DATABASE PERSISTENCE: PASS");
        console.log("CONTENT HASH INTEGRITY: PASS");
        console.log("DRAFT STATUS: PASS");

        await page.getByRole("button",{
            name:"Preview template",
            exact:true
        }).click();

        const iframe = page.getByTestId(
            "custom-template-preview"
        );

        await visible(
            iframe,
            "ISOLATED PREVIEW FRAME"
        );

        assert.equal(
            await iframe.getAttribute("sandbox"),
            ""
        );

        assert.equal(
            await iframe.getAttribute("referrerpolicy"),
            "no-referrer"
        );

        const srcDoc = await iframe.getAttribute("srcdoc");

        assert.ok(srcDoc.includes("script-src 'none'"));
        assert.ok(srcDoc.includes("default-src 'none'"));
        assert.ok(srcDoc.includes("form-action 'none'"));

        console.log("IFRAME SANDBOX CONFIGURATION: PASS");
        console.log("PREVIEW CSP CONFIGURATION: PASS");

        const frame = page.frameLocator(
            '[data-testid="custom-template-preview"]'
        );

        await visible(
            frame.getByRole("heading",{
                name:"Documentation portal",
                exact:true
            }),
            "IMPORTED HTML VISUAL PREVIEW"
        );

        assert.equal(
            await frame.getByRole("heading",{
                name:"Documentation portal",
                exact:true
            }).evaluate(
                element=>getComputedStyle(element).color
            ),
            "rgb(255, 102, 0)"
        );

        assert.equal(
            await frame.locator("script").count(),0
        );

        assert.equal(
            await frame.locator("form").count(),0
        );

        assert.equal(
            await frame.locator("img").count(),0
        );

        console.log("IMPORTED INLINE STYLE: PASS");
        console.log("UNSUPPORTED PREVIEW ELEMENTS ABSENT: PASS");

        await page.getByRole("button",{
            name:"Close preview",
            exact:true
        }).click();

        await iframe.waitFor({state:"detached"});

        console.log("PREVIEW CLOSE CONTROL: PASS");

        await check(
            await request(
                outsiderSession.context,
                "GET",
                previewEndpoint(workspace,templateId)
            ),
            403,
            "CROSS-WORKSPACE PREVIEW REJECTED"
        );

        await check(
            await request(
                outsiderSession.context,
                "GET",
                previewEndpoint(otherWorkspace,templateId)
            ),
            404,
            "CROSS-WORKSPACE TEMPLATE REFERENCE REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "GET",
                previewEndpoint(workspace,"invalid")
            ),
            400,
            "INVALID TEMPLATE REFERENCE REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "GET",
                previewEndpoint(workspace,randomUUID())
            ),
            404,
            "UNKNOWN TEMPLATE REJECTED"
        );

        const memberInventory = await check(
            await request(
                memberSession.context,
                "GET",endpoint(workspace)
            ),
            200,
            "MEMBER READ-ONLY INVENTORY"
        );

        const inventory = await memberInventory.json();

        assert.equal(inventory.templates.length,1);

        assert.equal(
            Object.hasOwn(
                inventory.templates[0],
                "sanitized_html"
            ),
            false
        );

        console.log("INVENTORY RESPONSE FIELD RESTRICTIONS: PASS");

        await memberSession.page.getByRole("button",{
            name:"Custom Templates",
            exact:true
        }).click();

        await visible(
            memberSession.page.getByText(
                "Read-only template access.",
                {exact:true}
            ),
            "MEMBER DASHBOARD RESTRICTIONS"
        );

        assert.equal(
            await memberSession.page.locator(
                "#template-file"
            ).count(),
            0
        );

        await memberSession.page.getByRole("button",{
            name:"Preview template",
            exact:true
        }).click();

        await visible(
            memberSession.page.frameLocator(
                '[data-testid="custom-template-preview"]'
            ).getByRole("heading",{
                name:"Documentation portal",
                exact:true
            }),
            "MEMBER AUTHORIZED PREVIEW"
        );

        await check(
            await request(
                adminSession.context,
                "POST",endpoint(workspace),
                {
                    ...input,
                    name:"Administrator sample",
                    html:"<h1>Administrator documentation</h1>"
                }
            ),
            201,
            "ADMIN TEMPLATE IMPORT"
        );

        await page.reload();

        await page.getByRole("button",{
            name:"Custom Templates",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:input.name,
                exact:true
            }),
            "PERSISTENT TEMPLATE RELOAD"
        );

        const alteredHtml =
            template.sanitized_html.replace(
                "Documentation portal",
                "Modified documentation"
            );

        await db.query(
            `UPDATE custom_templates
             SET sanitized_html=$2,size_bytes=$3
             WHERE id=$1`,
            [
                templateId,
                alteredHtml,
                Buffer.byteLength(alteredHtml,"utf8")
            ]
        );

        await check(
            await request(
                ownerSession.context,
                "GET",
                previewEndpoint(workspace,templateId)
            ),
            409,
            "MODIFIED TEMPLATE INTEGRITY REJECTED"
        );

        await db.query(
            `UPDATE custom_templates
             SET sanitized_html=$2,size_bytes=$3
             WHERE id=$1`,
            [
                templateId,
                template.sanitized_html,
                template.size_bytes
            ]
        );

        await check(
            await request(
                ownerSession.context,
                "GET",
                previewEndpoint(workspace,templateId)
            ),
            200,
            "RESTORED TEMPLATE INTEGRITY"
        );

        const audit = await db.query(
            `SELECT action FROM audit_events
             WHERE workspace_id=$1
               AND action='template.import'`,
            [workspace]
        );

        assert.equal(audit.rowCount,2);

        console.log("TEMPLATE AUDIT PERSISTENCE: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [owner.id]
        );

        await check(
            await request(
                ownerSession.context,
                "GET",endpoint(workspace)
            ),
            401,
            "DISABLED ACCOUNT INVENTORY REJECTED"
        );

        await check(
            await request(
                ownerSession.context,
                "GET",
                previewEndpoint(workspace,templateId)
            ),
            401,
            "DISABLED ACCOUNT PREVIEW REJECTED"
        );

        assert.deepEqual(externalRequests,[]);
        assert.deepEqual(downloads,[]);
        assert.deepEqual(browserErrors,[]);

        console.log("EXTERNAL PREVIEW REQUESTS: NONE");
        console.log("UNEXPECTED DOWNLOADS: NONE");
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