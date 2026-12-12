const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

const base = "http://localhost:3017";

class BrowserSession {
    constructor() {
        this.cookies = new Map();
    }

    async request(path, options = {}) {
        const headers = new Headers(options.headers || {});

        if (this.cookies.size) {
            headers.set(
                "cookie",
                [...this.cookies]
                    .map(([key, value]) => key + "=" + value)
                    .join("; ")
            );
        }

        const response = await fetch(base + path, {
            ...options,
            headers,
            redirect: "manual"
        });

        for (const cookie of response.headers.getSetCookie()) {
            const pair = cookie.split(";")[0];
            const index = pair.indexOf("=");
            const name = pair.slice(0, index);
            const value = pair.slice(index + 1);

            if (!value || /Max-Age=0(?:;|$)/i.test(cookie)) {
                this.cookies.delete(name);
            } else {
                this.cookies.set(name, value);
            }
        }

        return response;
    }

    async login(email, password) {
        const csrfResponse = await this.request("/api/auth/csrf");
        assert.equal(csrfResponse.status, 200);

        const { csrfToken } = await csrfResponse.json();

        return this.request("/api/auth/callback/credentials", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Auth-Return-Redirect": "1"
            },
            body: new URLSearchParams({
                csrfToken,
                email,
                password,
                callbackUrl: base + "/dashboard"
            })
        });
    }

    async session() {
        const response = await this.request("/api/auth/session");
        assert.equal(response.status, 200);
        return response.json();
    }

    async logout() {
        const csrfResponse = await this.request("/api/auth/csrf");
        const { csrfToken } = await csrfResponse.json();

        return this.request("/api/auth/signout", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Auth-Return-Redirect": "1"
            },
            body: new URLSearchParams({
                csrfToken,
                callbackUrl: base + "/login"
            })
        });
    }
}

async function dashboardDenied(browser) {
    const response = await browser.request("/dashboard");
    const body = await response.text();

    const location = response.headers.get("location") || "";

    assert.ok(
        location.includes("/login") ||
        body.includes("NEXT_REDIRECT") && body.includes("/login"),
        "Expected dashboard access denial"
    );
}

async function main() {
    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    const suffix = crypto.randomUUID();
    const users = [crypto.randomUUID(), crypto.randomUUID()];
    const workspaces = [crypto.randomUUID(), crypto.randomUUID()];

    const emails = [
        "acceptance-a-" + suffix + "@example.invalid",
        "acceptance-b-" + suffix + "@example.invalid"
    ];

    const names = [
        "Acceptance-Workspace-A-" + suffix,
        "Acceptance-Workspace-B-" + suffix
    ];

    const password = crypto.randomBytes(24).toString("hex");
    const hash = await bcrypt.hash(password, 12);

    try {
        console.log("CREATE ISOLATED TEST ACCOUNTS");

        await db.query("BEGIN");

        try {
            for (let i = 0; i < 2; i++) {
                await db.query(`
                    INSERT INTO users(
                        id,email,password_hash,display_name
                    )
                    VALUES($1,$2,$3,$4)
                `, [
                    users[i],
                    emails[i],
                    hash,
                    "Acceptance User " + i
                ]);

                await db.query(`
                    INSERT INTO workspaces(id,name,slug)
                    VALUES($1,$2,$3)
                `, [
                    workspaces[i],
                    names[i],
                    workspaces[i]
                ]);

                await db.query(`
                    INSERT INTO workspace_members(
                        workspace_id,user_id,role
                    )
                    VALUES($1,$2,'owner')
                `, [workspaces[i], users[i]]);
            }

            await db.query("COMMIT");
        } catch (error) {
            await db.query("ROLLBACK");
            throw error;
        }

        const anonymous = new BrowserSession();

        await dashboardDenied(anonymous);
        console.log("ANONYMOUS DASHBOARD ACCESS DENIED: PASS");

        const invalid = new BrowserSession();

        await invalid.login(emails[0], "incorrect-password");

        const invalidSession = await invalid.session();

        assert.ok(!invalidSession?.user);
        console.log("INVALID PASSWORD REJECTED: PASS");

        const unknown = new BrowserSession();

        await unknown.login(
            "unknown-" + suffix + "@example.invalid",
            password
        );

        assert.ok(!(await unknown.session())?.user);
        console.log("UNKNOWN ACCOUNT REJECTED: PASS");

        const browserA = new BrowserSession();
        const browserB = new BrowserSession();

        const loginA = await browserA.login(emails[0], password);

        const cookieHeaders = loginA.headers.getSetCookie();

        const sessionCookie = cookieHeaders.find(
            value => /session-token/i.test(value)
        );

        assert.ok(sessionCookie, "Session cookie missing");
        assert.match(sessionCookie, /HttpOnly/i);
        assert.match(sessionCookie, /SameSite=Lax/i);

        console.log("HTTPONLY SESSION COOKIE: PASS");
        console.log("SAMESITE COOKIE POLICY: PASS");

        const sessionA = await browserA.session();

        assert.equal(sessionA.user.id, users[0]);
        assert.equal(sessionA.user.email, emails[0]);

        console.log("VALID LOGIN: PASS");
        console.log("SESSION IDENTITY: PASS");

        await browserB.login(emails[1], password);

        const sessionB = await browserB.session();

        assert.equal(sessionB.user.id, users[1]);

        const dashboardA = await browserA.request("/dashboard");
        const htmlA = await dashboardA.text();

        assert.equal(dashboardA.status, 200);
        assert.ok(htmlA.includes(names[0]));
        assert.ok(!htmlA.includes(names[1]));

        console.log("WORKSPACE A ISOLATION: PASS");

        const dashboardB = await browserB.request("/dashboard");
        const htmlB = await dashboardB.text();

        assert.equal(dashboardB.status, 200);
        assert.ok(htmlB.includes(names[1]));
        assert.ok(!htmlB.includes(names[0]));

        console.log("WORKSPACE B ISOLATION: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [users[1]]
        );

        await dashboardDenied(browserB);

        console.log("DISABLED ACCOUNT DASHBOARD DENIED: PASS");

        const disabledLogin = new BrowserSession();

        await disabledLogin.login(emails[1], password);

        assert.ok(!(await disabledLogin.session())?.user);

        console.log("DISABLED ACCOUNT LOGIN DENIED: PASS");

        await browserA.logout();

        assert.ok(!(await browserA.session())?.user);

        await dashboardDenied(browserA);

        console.log("LOGOUT: PASS");
        console.log("POST-LOGOUT DASHBOARD DENIED: PASS");

    } finally {
        await db.query(
            "DELETE FROM workspace_members WHERE workspace_id=ANY($1::uuid[])",
            [workspaces]
        );

        await db.query(
            "DELETE FROM workspaces WHERE id=ANY($1::uuid[])",
            [workspaces]
        );

        await db.query(
            "DELETE FROM users WHERE id=ANY($1::uuid[])",
            [users]
        );

        console.log("TEMPORARY TEST ACCOUNTS REMOVED");

        await db.end();
    }
}

main().catch(error => {
    console.error(error.stack);
    process.exit(1);
});