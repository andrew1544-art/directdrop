const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

const {
    randomUUID,
    generateKeyPairSync,
    createHash
} = require("node:crypto");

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

    const pair = generateKeyPairSync("ed25519");

    const publicPem = pair.publicKey.export({
        type:"spki",
        format:"pem"
    }).toString();

    const fingerprint = createHash("sha256")
        .update(pair.publicKey.export({
            type:"spki",
            format:"der"
        }))
        .digest("hex");

    const input = {
        publisherName:"Runtime Test Publisher",
        publicKeyPem:publicPem
    };

    const endpoint = id =>
        base+"/api/publishers?workspaceId="+id;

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

        tab.on("pageerror",error => {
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
            url => url.pathname === "/dashboard",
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
            ...(data === undefined ? {} : {data})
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
                    "Publisher "+account.role
                ]
            );
        }

        await db.query(
            `INSERT INTO workspaces(id,name,slug)
             VALUES
                ($1::uuid,'Publisher Acceptance A',$1::uuid::text),
                ($2::uuid,'Publisher Acceptance B',$2::uuid::text)`,
            [workspace,otherWorkspace]
        );

        for (const account of accounts) {
            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 ) VALUES($1,$2,$3)`,
                [
                    account.role === "outsider"
                        ? otherWorkspace
                        : workspace,
                    account.id,
                    account.role === "outsider"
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
            "ANONYMOUS INVENTORY REJECTED"
        );

        await expectStatus(
            await request(
                anonymous,"POST",endpoint(workspace),input
            ),
            401,
            "ANONYMOUS REGISTRATION REJECTED"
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
                outsiderSession.context,
                "POST",
                endpoint(workspace),
                input
            ),
            403,
            "CROSS-WORKSPACE REGISTRATION REJECTED"
        );

        await expectStatus(
            await request(
                memberSession.context,
                "POST",
                endpoint(workspace),
                input
            ),
            403,
            "MEMBER REGISTRATION REJECTED"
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
            "CROSS-ORIGIN REGISTRATION REJECTED"
        );

        await expectStatus(
            await request(
                ownerSession.context,
                "POST",
                endpoint(workspace),
                {...input,status:"authorized"}
            ),
            400,
            "CLIENT-SUPPLIED TRUST STATUS REJECTED"
        );

        await expectStatus(
            await request(
                ownerSession.context,
                "POST",
                endpoint(workspace),
                {...input,publicKeyPem:"invalid"}
            ),
            400,
            "MALFORMED PUBLIC KEY REJECTED"
        );

        await page.getByRole("button",{
            name:"Publishers",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Publisher registry",
                exact:true
            }),
            "PUBLISHER DASHBOARD NAVIGATION"
        );

        await visible(
            page.getByText("No publishers registered.",{
                exact:true
            }),
            "EMPTY PUBLISHER INVENTORY"
        );

        await page.locator("#publisher-name")
            .fill(input.publisherName);

        await page.locator("#publisher-public-key")
            .fill(publicPem);

        await page.getByRole("button",{
            name:"Register publisher",
            exact:true
        }).click();

        const card = page.locator("article").filter({
            hasText:input.publisherName
        });

        await visible(
            card.getByRole("heading",{
                name:input.publisherName
            }),
            "BROWSER PUBLISHER REGISTRATION"
        );

        await visible(
            card.getByText("pending",{exact:true}),
            "PENDING TRUST STATUS"
        );

        await visible(
            card.getByText(fingerprint,{exact:true}),
            "PUBLIC KEY FINGERPRINT DISPLAY"
        );

        const stored = await db.query(
            `SELECT id,status,fingerprint,public_key_pem
             FROM publisher_keys
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(stored.rowCount,1);
        assert.equal(stored.rows[0].status,"pending");
        assert.equal(stored.rows[0].fingerprint,fingerprint);
        assert.equal(stored.rows[0].public_key_pem,publicPem);

        const publisherId = stored.rows[0].id;

        console.log("PUBLISHER DATABASE PERSISTENCE: PASS");

        await expectStatus(
            await request(
                ownerSession.context,
                "POST",
                endpoint(workspace),
                input
            ),
            409,
            "DUPLICATE PUBLISHER REJECTED"
        );

        const inventory = await expectStatus(
            await request(
                memberSession.context,
                "GET",
                endpoint(workspace)
            ),
            200,
            "MEMBER READ-ONLY INVENTORY"
        );

        const inventoryBody = await inventory.json();

        assert.equal(inventoryBody.publishers.length,1);

        assert.equal(
            Object.hasOwn(
                inventoryBody.publishers[0],
                "public_key_pem"
            ),
            false
        );

        console.log("INVENTORY RESPONSE FIELD RESTRICTIONS: PASS");

        const revoke = {
            publisherId,
            action:"revoke"
        };

        await expectStatus(
            await request(
                adminSession.context,
                "PATCH",
                endpoint(workspace),
                revoke
            ),
            403,
            "ADMIN REVOCATION REJECTED"
        );

        await expectStatus(
            await request(
                memberSession.context,
                "PATCH",
                endpoint(workspace),
                revoke
            ),
            403,
            "MEMBER REVOCATION REJECTED"
        );

        await expectStatus(
            await request(
                outsiderSession.context,
                "PATCH",
                endpoint(workspace),
                revoke
            ),
            403,
            "CROSS-WORKSPACE REVOCATION REJECTED"
        );

        await memberSession.page.getByRole("button",{
            name:"Publishers",
            exact:true
        }).click();

        await visible(
            memberSession.page.getByRole("heading",{
                name:input.publisherName
            }),
            "MEMBER BROWSER INVENTORY"
        );

        assert.equal(
            await memberSession.page.getByRole("button",{
                name:"Register publisher",
                exact:true
            }).count(),
            0
        );

        assert.equal(
            await memberSession.page.getByRole("button",{
                name:"Revoke publisher",
                exact:true
            }).count(),
            0
        );

        console.log("MEMBER BROWSER MUTATION CONTROLS HIDDEN: PASS");

        await card.getByRole("button",{
            name:"Revoke publisher",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Confirm publisher revocation"
            }),
            "REVOCATION CONFIRMATION"
        );

        await page.getByRole("button",{
            name:"Cancel",
            exact:true
        }).click();

        await visible(
            card.getByText("pending",{exact:true}),
            "REVOCATION CANCELLATION"
        );

        await card.getByRole("button",{
            name:"Revoke publisher",
            exact:true
        }).click();

        await page.getByRole("button",{
            name:"Confirm revocation",
            exact:true
        }).click();

        await visible(
            card.getByText("revoked",{exact:true}),
            "BROWSER PUBLISHER REVOCATION"
        );

        const revoked = await db.query(
            `SELECT status,revoked_by,revoked_at
             FROM publisher_keys WHERE id=$1`,
            [publisherId]
        );

        assert.equal(revoked.rows[0].status,"revoked");
        assert.equal(revoked.rows[0].revoked_by,owner.id);
        assert.ok(revoked.rows[0].revoked_at);

        console.log("REVOCATION DATABASE PERSISTENCE: PASS");

        await expectStatus(
            await request(
                ownerSession.context,
                "PATCH",
                endpoint(workspace),
                revoke
            ),
            404,
            "REPEATED REVOCATION REJECTED"
        );

        const audit = await db.query(
            `SELECT action FROM audit_events
             WHERE workspace_id=$1`,
            [workspace]
        );

        const actions = audit.rows.map(row => row.action);

        assert.ok(actions.includes("publisher.register"));
        assert.ok(actions.includes("publisher.revoke"));

        console.log("PUBLISHER AUDIT EVENTS: PASS");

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
                path:"publisher-acceptance-failure.png",
                fullPage:true
            }).catch(()=>{});
        }

        throw error;

    } finally {
        if (browser) await browser.close();

        try {
            const ids = [workspace,otherWorkspace];

            for (const table of [
                "publisher_keys",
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