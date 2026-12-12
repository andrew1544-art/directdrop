const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");

async function main() {
    const base = process.env.APP_URL;

    const db = new Client({
        connectionString:process.env.DATABASE_URL
    });

    const workspace = randomUUID();
    const otherWorkspace = randomUUID();

    const accounts = ["owner","admin","member","outsider"].map(role => ({
        id:randomUUID(),
        role,
        email:randomUUID()+"@example.invalid",
        password:randomUUID()+"!Aa9"
    }));

    const [owner,admin,member,outsider] = accounts;

    const config = {
        brandName:"Acceptance Software",
        heading:"Acceptance landing page",
        description:"Review the sample document.",
        backgroundColor:"#020617",
        surfaceColor:"#0F172A",
        textColor:"#F8FAFC",
        primaryColor:"#EA580C",
        buttonTextColor:"#FFFFFF",
        layout:"split",
        borderRadius:20,
        buttonLabel:"Download document"
    };

    const input = {
        name:"Runtime acceptance theme",
        config
    };

    const endpoint = id =>
        base+"/api/themes?workspaceId="+id;

    let browser;
    let page;

    const browserErrors = [];

    await db.connect();

    async function visible(locator,label) {
        await locator.waitFor({
            state:"visible",
            timeout:20000
        });

        console.log(label+": PASS");
    }

    async function expectStatus(response,status,label) {
        assert.equal(
            response.status(),
            status,
            label
        );

        console.log(label+": PASS");

        return response;
    }

    async function login(account) {
        const context = await browser.newContext();
        const tab = await context.newPage();

        tab.on("pageerror",error=>{
            browserErrors.push(error.message);
        });

        await tab.goto(base+"/login");

        await tab.locator('input[type="email"]')
            .fill(account.email);

        await tab.locator('input[type="password"]')
            .fill(account.password);

        await tab.locator('button[type="submit"]')
            .click();

        await tab.waitForURL(
            url=>url.pathname==="/dashboard",
            {timeout:20000}
        );

        return {context,page:tab};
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
            const hash = await bcrypt.hash(
                account.password,12
            );

            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 ) VALUES($1,$2,$3,$4)`,
                [
                    account.id,
                    account.email,
                    hash,
                    "Theme "+account.role
                ]
            );
        }

        for (const id of [workspace,otherWorkspace]) {
            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,$2,$3)`,
                [id,"Theme Acceptance",id]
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

        await expectStatus(
            await request(
                anonymous,"GET",endpoint(workspace)
            ),
            401,
            "ANONYMOUS THEME INVENTORY REJECTED"
        );

        await expectStatus(
            await request(
                anonymous,"POST",endpoint(workspace),input
            ),
            401,
            "ANONYMOUS THEME CREATION REJECTED"
        );

        await anonymous.close();

        const ownerSession = await login(owner);
        const adminSession = await login(admin);
        const memberSession = await login(member);
        const outsiderSession = await login(outsider);

        page = ownerSession.page;

        console.log("ALL TEST ACCOUNTS AUTHENTICATED: PASS");

        await expectStatus(
            await request(
                outsiderSession.context,
                "GET",
                endpoint(workspace)
            ),
            403,
            "CROSS-WORKSPACE INVENTORY REJECTED"
        );

        await expectStatus(
            await request(
                memberSession.context,
                "POST",
                endpoint(workspace),
                input
            ),
            403,
            "MEMBER THEME CREATION REJECTED"
        );

        await expectStatus(
            await request(
                ownerSession.context,
                "POST",
                endpoint(workspace),
                input,
                "https://example.invalid"
            ),
            403,
            "CROSS-ORIGIN MUTATION REJECTED"
        );

        await expectStatus(
            await request(
                ownerSession.context,
                "POST",
                endpoint(workspace),
                {
                    ...input,
                    config:{
                        ...config,
                        primaryColor:"invalid"
                    }
                }
            ),
            400,
            "INVALID THEME COLOR REJECTED"
        );

        await expectStatus(
            await request(
                ownerSession.context,
                "POST",
                endpoint(workspace),
                {
                    ...input,
                    config:{
                        ...config,
                        customScript:"alert(1)"
                    }
                }
            ),
            400,
            "UNSUPPORTED SCRIPT CONFIGURATION REJECTED"
        );

        await page.getByRole("button",{
            name:"Themes",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Theme editor",
                exact:true
            }),
            "THEME DASHBOARD NAVIGATION"
        );

        await visible(
            page.getByText("No themes saved.",{
                exact:true
            }),
            "EMPTY THEME INVENTORY"
        );

        await page.locator("#theme-name")
            .fill(input.name);

        for (const key of [
            "brandName",
            "heading",
            "description",
            "buttonLabel"
        ]) {
            await page.locator("#theme-"+key)
                .fill(config[key]);
        }

        await page.locator("#theme-primaryColor")
            .fill(config.primaryColor);

        await page.locator("#theme-layout")
            .selectOption(config.layout);

        await page.locator("#theme-radius")
            .fill(String(config.borderRadius));

        const preview = page.getByTestId("theme-preview");

        await visible(
            preview.getByText(config.heading,{
                exact:true
            }),
            "LIVE HEADING PREVIEW"
        );

        await visible(
            preview.getByText(config.brandName,{
                exact:true
            }),
            "LIVE BRANDING PREVIEW"
        );

        const previewButton = preview.getByRole("button",{
            name:config.buttonLabel,
            exact:true
        });

        assert.equal(
            await previewButton.isDisabled(),
            true
        );

        assert.equal(
            await previewButton.evaluate(
                element=>getComputedStyle(element).backgroundColor
            ),
            "rgb(234, 88, 12)"
        );

        console.log("LIVE COLOR PREVIEW: PASS");
        console.log("PREVIEW DOWNLOAD CONTROL INACTIVE: PASS");

        await page.getByRole("button",{
            name:"Save theme",
            exact:true
        }).click();

        await visible(
            page.getByText("Theme saved successfully.",{
                exact:true
            }),
            "BROWSER THEME SAVE"
        );

        await visible(
            page.getByRole("button",{
                name:input.name,
                exact:true
            }),
            "SAVED THEME INVENTORY"
        );

        const stored = await db.query(
            `SELECT id,name,config FROM themes
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(stored.rowCount,1);
        assert.equal(stored.rows[0].name,input.name);
        const normalizeColors = value => {
            const normalized = {...value};

            for (const key of [
                "backgroundColor",
                "surfaceColor",
                "textColor",
                "primaryColor",
                "buttonTextColor"
            ]) {
                assert.match(
                    normalized[key],
                    /^#[0-9a-fA-F]{6}$/
                );

                normalized[key] =
                    normalized[key].toLowerCase();
            }

            return normalized;
        };

        assert.deepEqual(
            normalizeColors(stored.rows[0].config),
            normalizeColors(config)
        );

        const themeId = stored.rows[0].id;

        console.log("THEME DATABASE PERSISTENCE: PASS");

        const updatedInput = {
            name:"Updated acceptance theme",
            config:{
                ...config,
                heading:"Updated landing page",
                layout:"compact"
            }
        };

        await expectStatus(
            await request(
                adminSession.context,
                "PATCH",
                endpoint(workspace),
                {
                    themeId,
                    theme:updatedInput
                }
            ),
            200,
            "ADMIN THEME UPDATE"
        );

        await expectStatus(
            await request(
                memberSession.context,
                "PATCH",
                endpoint(workspace),
                {
                    themeId,
                    theme:input
                }
            ),
            403,
            "MEMBER THEME UPDATE REJECTED"
        );

        await expectStatus(
            await request(
                outsiderSession.context,
                "PATCH",
                endpoint(otherWorkspace),
                {
                    themeId,
                    theme:input
                }
            ),
            404,
            "CROSS-WORKSPACE THEME REFERENCE REJECTED"
        );

        await page.reload();

        await page.getByRole("button",{
            name:"Themes",
            exact:true
        }).click();

        await page.getByRole("button",{
            name:updatedInput.name,
            exact:true
        }).click();

        assert.equal(
            await page.locator("#theme-heading").inputValue(),
            updatedInput.config.heading
        );

        assert.equal(
            await page.locator("#theme-layout").inputValue(),
            "compact"
        );

        console.log("SAVED THEME RELOAD: PASS");

        await page.locator("#theme-heading")
            .fill("Browser edited heading");

        await page.getByRole("button",{
            name:"Save theme",
            exact:true
        }).click();

        await visible(
            page.getByText("Theme saved successfully.",{
                exact:true
            }),
            "BROWSER THEME EDIT"
        );

        const updated = await db.query(
            "SELECT config FROM themes WHERE id=$1",
            [themeId]
        );

        assert.equal(
            updated.rows[0].config.heading,
            "Browser edited heading"
        );

        console.log("BROWSER EDIT DATABASE PERSISTENCE: PASS");

        await memberSession.page.getByRole("button",{
            name:"Themes",
            exact:true
        }).click();

        await memberSession.page.getByRole("button",{
            name:updatedInput.name,
            exact:true
        }).click();

        await visible(
            memberSession.page.getByText(
                "Read-only theme access.",
                {exact:true}
            ),
            "MEMBER READ-ONLY THEME ACCESS"
        );

        assert.equal(
            await memberSession.page.locator(
                "#theme-heading"
            ).isDisabled(),
            true
        );

        assert.equal(
            await memberSession.page.getByRole("button",{
                name:"Save theme",
                exact:true
            }).count(),
            0
        );

        console.log("MEMBER EDITING CONTROLS RESTRICTED: PASS");

        const audit = await db.query(
            `SELECT action FROM audit_events
             WHERE workspace_id=$1`,
            [workspace]
        );

        const actions = audit.rows.map(row=>row.action);

        assert.ok(actions.includes("theme.create"));
        assert.ok(actions.includes("theme.update"));

        console.log("THEME AUDIT PERSISTENCE: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [owner.id]
        );

        await expectStatus(
            await request(
                ownerSession.context,
                "GET",
                endpoint(workspace)
            ),
            401,
            "DISABLED ACCOUNT REJECTED"
        );

        assert.deepEqual(browserErrors,[]);

        console.log("BROWSER JAVASCRIPT ERRORS: NONE");

    } catch(error) {
        if (page) {
            await page.screenshot({
                path:"theme-acceptance-failure.png",
                fullPage:true
            }).catch(()=>{});
        }

        throw error;

    } finally {
        if (browser) await browser.close();

        try {
            const ids = [workspace,otherWorkspace];

            for (const table of [
                "themes",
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