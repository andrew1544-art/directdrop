const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

const {
    S3Client,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");

async function main() {
    const base = process.env.APP_URL;

    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    const s3 = new S3Client({
        endpoint: process.env.S3_ENDPOINT,
        region: process.env.S3_REGION,
        forcePathStyle: true,
        credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
        }
    });

    const user = randomUUID();
    const workspace = randomUUID();
    const secondWorkspace = randomUUID();
    const share = randomUUID();

    const email = user + "@example.invalid";
    const password = randomUUID() + "!Aa9";
    const hash = await bcrypt.hash(password,12);

    let browser;
    let page;

    const browserErrors = [];

    await db.connect();

    async function visible(locator,label) {
        await locator.waitFor({
            state: "visible",
            timeout: 20000
        });

        console.log(label + ": PASS");
    }

    try {
        await db.query(
            `INSERT INTO users(
                id,email,password_hash,display_name
             ) VALUES($1,$2,$3,'Browser Acceptance')`,
            [user,email,hash]
        );

        await db.query(
            `INSERT INTO workspaces(id,name,slug)
             VALUES
                ($1,'Acceptance Workspace A',$3),
                ($2,'Acceptance Workspace B',$4)`,
            [
                workspace,
                secondWorkspace,
                workspace,
                secondWorkspace
            ]
        );

        await db.query(
            `INSERT INTO workspace_members(
                workspace_id,user_id,role
             ) VALUES
                ($1,$3,'owner'),
                ($2,$3,'owner')`,
            [workspace,secondWorkspace,user]
        );

        // Metadata-only share for lifecycle testing.
        // No downloadable artifacts or approval changes.

        await db.query(
            `INSERT INTO shares(
                id,public_id,workspace_id,created_by,
                title,description,access_mode,expires_at
             ) VALUES(
                $1,$2,$3,$4,
                'Lifecycle Acceptance',
                'Metadata-only test share',
                'public',
                NOW() + INTERVAL '1 day'
             )`,
            [share,randomUUID(),workspace,user]
        );

        browser = await chromium.launch({
            headless: true
        });

        const context = await browser.newContext();

        page = await context.newPage();

        page.on("pageerror",error => {
            browserErrors.push(error.message);
        });

        console.log("CHROMIUM STARTUP: PASS");

        await page.goto(base + "/dashboard");

        await page.waitForURL(
            url => url.pathname === "/login"
        );

        console.log("ANONYMOUS DASHBOARD REDIRECT: PASS");

        await page.locator('input[type="email"]').fill(email);

        await page.locator('input[type="password"]').fill(password);

        await page.locator('button[type="submit"]').click();

        await page.waitForURL(
            url => url.pathname === "/dashboard",
            { timeout: 20000 }
        );

        await visible(
            page.getByRole("heading",{
                name:"Welcome, Browser Acceptance"
            }),
            "DASHBOARD LOGIN"
        );

        const selector = page.locator("#workspace-selector");

        await selector.selectOption(workspace);

        await visible(
            page.getByText("No artifacts uploaded yet.",{
                exact:true
            }),
            "EMPTY ARTIFACT INVENTORY"
        );

        await page.locator('input[type="file"]').setInputFiles({
            name:"browser-acceptance.txt",
            mimeType:"text/plain",
            buffer:Buffer.from(
                "Harmless Direct Drop browser acceptance fixture."
            )
        });

        await page.getByRole("button",{
            name:"Upload and scan",
            exact:true
        }).click();

        await visible(
            page.getByText("browser-acceptance.txt",{
                exact:true
            }),
            "BROWSER ARTIFACT UPLOAD"
        );

        const artifactCard = page.locator("article").filter({
            hasText:"browser-acceptance.txt"
        });

        await visible(
            artifactCard.getByText("clean",{exact:true}),
            "MALWARE SCAN STATUS"
        );

        await visible(
            artifactCard.getByText("quarantined",{exact:true}),
            "QUARANTINE STATUS"
        );

        await artifactCard.getByRole("button",{
            name:"Verify integrity"
        }).click();

        await visible(
            artifactCard.getByText("Integrity: verified",{
                exact:true
            }),
            "BROWSER INTEGRITY VERIFICATION"
        );

        console.log("\n========== REVIEW ACCEPTANCE ==========");

        await page.getByRole("button",{
            name:"Artifact Review",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Artifact review",
                exact:true
            }),
            "REVIEW NAVIGATION"
        );

        const reviewCard = page.locator("article").filter({
            hasText:"Approval readiness: incomplete"
        }).first();

        await visible(
            reviewCard,
            "REVIEW INVENTORY"
        );

        for (const label of [
            "Stored file integrity",
            "Recorded malware scan",
            "Recorded signature status",
            "Recorded publisher",
            "Independent publisher authorization",
            "Distribution status"
        ]) {
            await visible(
                reviewCard.getByText(label,{exact:true}),
                "REVIEW FIELD: "+label
            );
        }

        await visible(
            reviewCard.getByText("quarantined",{exact:true}),
            "INITIAL QUARANTINE STATUS"
        );

        await reviewCard.getByRole("button",{
            name:"Verify stored integrity",
            exact:true
        }).click();

        await visible(
            reviewCard.getByText("verified",{exact:true}),
            "REVIEW INTEGRITY VERIFICATION"
        );

        await visible(
            reviewCard.getByText(
                "Approval readiness: incomplete",
                {exact:true}
            ),
            "APPROVAL REQUIREMENTS PRESERVED"
        );

        await visible(
            reviewCard.getByText("quarantined",{exact:true}),
            "QUARANTINE PRESERVATION"
        );

        await page.getByRole("button",{
            name:"Refresh review",
            exact:true
        }).click();

        const integrityRow = reviewCard.getByText(
            "Stored file integrity",
            {exact:true}
        ).locator("..");

        await visible(
            integrityRow.getByText(
                "Not evaluated",
                {exact:true}
            ),
            "REVIEW REFRESH"
        );

        await page.getByRole("button",{
            name:"Artifacts",
            exact:true
        }).click();

        console.log("RETURN TO ARTIFACT INVENTORY: PASS");



        await selector.selectOption(secondWorkspace);

        await visible(
            page.getByText("No artifacts uploaded yet.",{
                exact:true
            }),
            "SECOND WORKSPACE INVENTORY"
        );

        assert.equal(
            await page.getByText("browser-acceptance.txt",{
                exact:true
            }).count(),
            0
        );

        console.log("BROWSER WORKSPACE ISOLATION: PASS");

        await selector.selectOption(workspace);

        await visible(
            page.getByText("browser-acceptance.txt",{
                exact:true
            }),
            "WORKSPACE RETURN"
        );

        await page.getByRole("button",{
            name:"Shares",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Lifecycle Acceptance"
            }),
            "SHARE INVENTORY"
        );

        const shareCard = page.locator("article").filter({
            hasText:"Lifecycle Acceptance"
        });

        await shareCard.getByRole("button",{
            name:"Revoke",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Confirm revoke"
            }),
            "REVOCATION CONFIRMATION"
        );

        await page.getByRole("button",{
            name:"Cancel",
            exact:true
        }).click();

        assert.equal(
            await page.getByRole("heading",{
                name:"Confirm revoke"
            }).count(),
            0
        );

        console.log("REVOCATION CANCEL: PASS");

        await shareCard.getByRole("button",{
            name:"Revoke",
            exact:true
        }).click();

        await page.getByRole("button",{
            name:"Confirm",
            exact:true
        }).click();

        await visible(
            shareCard.getByText("revoked",{exact:true}),
            "SHARE REVOCATION"
        );

        const revoked = await db.query(
            "SELECT revoked_at FROM shares WHERE id=$1",
            [share]
        );

        assert.ok(revoked.rows[0].revoked_at);

        console.log("REVOCATION DATABASE PERSISTENCE: PASS");

        await shareCard.getByRole("button",{
            name:"Delete",
            exact:true
        }).click();

        await page.getByRole("button",{
            name:"Confirm",
            exact:true
        }).click();

        await visible(
            page.getByText("No shares available.",{
                exact:true
            }),
            "SHARE DELETION"
        );

        const deleted = await db.query(
            "SELECT deleted_at FROM shares WHERE id=$1",
            [share]
        );

        assert.ok(deleted.rows[0].deleted_at);

        console.log("DELETION DATABASE PERSISTENCE: PASS");

        await page.getByRole("button",{
            name:"Security",
            exact:true
        }).click();

        await visible(
            page.getByRole("heading",{
                name:"Distribution security"
            }),
            "SECURITY PAGE NAVIGATION"
        );

        await page.getByRole("button",{
            name:"Sign out",
            exact:true
        }).click();

        await page.waitForURL(
            url => url.pathname === "/login",
            { timeout:20000 }
        );

        console.log("BROWSER LOGOUT: PASS");

        await page.goto(base + "/dashboard");

        await page.waitForURL(
            url => url.pathname === "/login"
        );

        console.log("POST-LOGOUT PROTECTION: PASS");

        assert.deepEqual(browserErrors,[]);

        console.log("BROWSER JAVASCRIPT ERRORS: NONE");

    } catch (error) {
        if (page) {
            await page.screenshot({
                path:"browser-acceptance-failure.png",
                fullPage:true
            }).catch(() => {});
        }

        throw error;

    } finally {
        if (browser) await browser.close();

        try {
            const ids = [workspace,secondWorkspace];

            const objects = await db.query(
                `SELECT object_key FROM artifacts
                 WHERE workspace_id=ANY($1::uuid[])`,
                [ids]
            );

            for (const object of objects.rows) {
                await s3.send(new DeleteObjectCommand({
                    Bucket:process.env.S3_BUCKET,
                    Key:object.object_key
                }));
            }

            for (const table of [
                "download_events",
                "share_artifacts",
                "shares",
                "artifacts",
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
                "DELETE FROM users WHERE id=$1",
                [user]
            );

            console.log("TEMPORARY TEST DATA CLEANUP: PASS");

        } finally {
            s3.destroy();
            await db.end();
        }
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});