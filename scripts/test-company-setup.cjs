const assert = require("node:assert/strict");
const { Client } = require("pg");
const { randomBytes } = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const path = require("node:path");
const bcrypt = require("bcryptjs");

const databaseName =
    "directdrop_setup_test_" + randomBytes(6).toString("hex");

const databaseUrl = new URL(process.env.DATABASE_URL);
const testUrl = new URL(databaseUrl);
testUrl.pathname = "/" + databaseName;

const base = "http://127.0.0.1:3017";
const setupKey = randomBytes(32).toString("hex");
const password = randomBytes(24).toString("hex");

const environment = {
    ...process.env,
    DATABASE_URL: testUrl.toString(),
    APP_URL: base,
    AUTH_URL: base,
    AUTH_SECRET: randomBytes(32).toString("hex"),
    COMPANY_SETUP_KEY: setupKey
};

const admin = new Client({
    connectionString: databaseUrl.toString()
});

let server;
let browser;
let testDatabase;
let created = false;
let connected = false;
let passed = 0;

function pass(label) {
    passed++;
    console.log("PASS:", label);
}

async function setup(input, origin = base) {
    return fetch(base + "/api/setup", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": origin,
            "Connection": "close"
        },
        body: JSON.stringify(input)
    });
}

async function main() {
    await admin.connect();
    connected = true;

    const existing = await admin.query(
        "SELECT id,email FROM users ORDER BY id"
    );

    await admin.query(
        `CREATE DATABASE "${databaseName}"`
    );

    created = true;
    pass("Isolated temporary database created");

    execFileSync(process.execPath, [
        "scripts/migrate.cjs"
    ], {
        env: environment,
        stdio: "inherit"
    });

    testDatabase = new Client({
        connectionString: testUrl.toString()
    });

    await testDatabase.connect();

    const initial = await testDatabase.query(
        "SELECT completed FROM installation_setup"
    );

    assert.equal(initial.rows[0].completed, false);
    pass("Fresh installation starts unregistered");

    server = spawn(process.execPath, [
        path.join(
            process.cwd(),
            "node_modules/next/dist/bin/next"
        ),
        "start",
        "--hostname", "127.0.0.1",
        "--port", "3017"
    ], {
        env: environment,
        stdio: "inherit",
        windowsHide: true
    });

    let ready = false;

    for (let i = 0; i < 60; i++) {
        if (server.exitCode !== null) {
            throw new Error("Test server exited");
        }

        try {
            const response = await fetch(
                base + "/api/setup"
            );

            if (response.ok) {
                const state = await response.json();

                assert.equal(state.completed, false);
                ready = true;
                break;
            }
        } catch {}

        await new Promise(
            resolve => setTimeout(resolve, 1000)
        );
    }

    assert.equal(ready, true);
    pass("Production server ready");

    browser = await chromium.launch({
        headless: true
    });

    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(base);

    await page.waitForURL("**/signup");

    await page.getByRole("heading", {
        name: "Set up your company"
    }).waitFor();

    pass("Homepage automatically opens signup");

    await page.goto(base + "/login");
    await page.waitForURL("**/signup");

    pass("Direct login redirects to signup");

    const registration = {
        companyName: "Acceptance Test Company",
        username: "testadministrator",
        email: "setup-test@example.com",
        password,
        confirmPassword: password,
        setupKey
    };

    let response = await setup(
        registration,
        "https://invalid.example"
    );

    assert.equal(response.status, 403);
    pass("Foreign request origin rejected");

    response = await setup({
        ...registration,
        setupKey: randomBytes(32).toString("hex")
    });

    assert.equal(response.status, 403);
    pass("Incorrect setup key rejected");

    response = await setup({
        ...registration,
        confirmPassword: "incorrect-password"
    });

    assert.equal(response.status, 400);
    pass("Mismatched passwords rejected");

    response = await setup({
        ...registration,
        username: "invalid username"
    });

    assert.equal(response.status, 400);
    pass("Invalid username rejected");

    for (let i = 0; i < 7; i++) {
        response = await setup({
            ...registration,
            setupKey: randomBytes(32).toString("hex")
        });

        assert.equal(response.status, 403);
    }

    response = await setup(registration);
    assert.equal(response.status, 429);

    pass("Persistent registration rate limit enforced");

    // Advance the test database's rate-limit window.
    // This affects only the isolated temporary database.
    await testDatabase.query(`
        UPDATE installation_setup_attempts
        SET window_started_at =
            NOW() - INTERVAL '16 minutes'
    `);

    await page.locator("#signup-companyName")
        .fill(registration.companyName);

    await page.locator("#signup-username")
        .fill(registration.username);

    await page.locator("#signup-email")
        .fill(registration.email);

    await page.locator("#signup-password")
        .fill(password);

    await page.locator("#signup-confirmPassword")
        .fill(password);

    await page.locator("#signup-setupKey")
        .fill(setupKey);

    await page.getByRole("button", {
        name: "Create company account"
    }).click();

    await page.waitForURL("**/login");

    pass("Browser company registration succeeds");

    const account = await testDatabase.query(`
        SELECT
            u.username,
            u.email,
            u.password_hash,
            w.name,
            m.role
        FROM users u
        JOIN workspace_members m
            ON m.user_id=u.id
        JOIN workspaces w
            ON w.id=m.workspace_id
    `);

    assert.equal(account.rowCount, 1);
    assert.equal(
        account.rows[0].username,
        registration.username
    );
    assert.equal(
        account.rows[0].email,
        registration.email
    );
    assert.equal(
        account.rows[0].name,
        registration.companyName
    );
    assert.equal(account.rows[0].role, "owner");

    pass("Company and administrator persisted");

    assert.notEqual(
        account.rows[0].password_hash,
        password
    );

    assert.equal(
        await bcrypt.compare(
            password,
            account.rows[0].password_hash
        ),
        true
    );

    pass("Password securely hashed");

    response = await fetch(base + "/api/setup");
    assert.equal(
        (await response.json()).completed,
        true
    );

    pass("Installation registration permanently closed");

    response = await setup(registration);
    assert.equal(response.status, 409);

    pass("Duplicate company registration rejected");

    await page.goto(base + "/signup");
    await page.waitForURL("**/login");

    pass("Completed installation blocks signup");

    await page.locator('input[name="email"]')
        .fill(registration.username.toUpperCase());

    await page.locator('input[name="password"]')
        .fill(password);

    await page.getByRole("button", {
        name: "Sign in",
        exact: true
    }).click();

    await page.waitForURL("**/dashboard");

    const workspaceSelector = page.locator("#workspace-selector");

    await workspaceSelector.waitFor({
        state: "visible"
    });

    const selectedCompany = await workspaceSelector
        .locator("option:checked")
        .textContent();

    assert.equal(
        selectedCompany?.trim(),
        registration.companyName
    );

    pass("Correct company workspace selected");

    pass("Case-insensitive username login works");

    const secondContext = await browser.newContext();
    const secondPage = await secondContext.newPage();

    await secondPage.goto(base);
    await secondPage.waitForURL("**/login");

    pass("New browser sees login instead of signup");

    await secondPage.locator('input[name="email"]')
        .fill(registration.email);

    await secondPage.locator('input[name="password"]')
        .fill(password);

    await secondPage.getByRole("button", {
        name: "Sign in",
        exact: true
    }).click();

    await secondPage.waitForURL("**/dashboard");

    pass("Email login works");

    const audit = await testDatabase.query(`
        SELECT COUNT(*)::int AS count
        FROM audit_events
        WHERE action='installation.setup'
          AND outcome='success'
    `);

    assert.equal(audit.rows[0].count, 1);
    pass("Registration audit event recorded");

    const preserved = await admin.query(
        "SELECT id,email FROM users ORDER BY id"
    );

    assert.deepEqual(preserved.rows, existing.rows);

    pass("Original administrator accounts preserved");

    console.log(
        "\nCOMPANY SETUP ACCEPTANCE:",
        passed + "/" + passed,
        "PASS"
    );
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(async () => {
    try {
        if (browser) await browser.close();

        if (server && server.exitCode === null) {
            const stopped = new Promise(
                resolve => server.once("exit", resolve)
            );

            server.kill();
            await stopped;
        }

        if (testDatabase) {
            await testDatabase.end();
        }

        if (created) {
            await admin.query(
                `DROP DATABASE "${databaseName}" WITH (FORCE)`
            );

            console.log("TEMPORARY DATABASE: REMOVED");
        }
    } catch {
        console.error("Test cleanup requires attention");
        process.exitCode = 1;
    } finally {
        if (connected) await admin.end();
    }
});