const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

const {
    S3Client,
    GetObjectCommand,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");

const base = "http://localhost:3017";

class Session {
    constructor() {
        this.cookies = new Map();
    }

    async request(path, options = {}) {
        const headers = new Headers(options.headers || {});
        headers.set("connection", "close");

        if (this.cookies.size) {
            headers.set(
                "cookie",
                [...this.cookies]
                    .map(([k,v]) => `${k}=${v}`)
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
            const name = pair.slice(0,index);
            const value = pair.slice(index+1);

            if (!value || /Max-Age=0(?:;|$)/i.test(cookie)) {
                this.cookies.delete(name);
            } else {
                this.cookies.set(name,value);
            }
        }

        return response;
    }

    async login(email,password) {
        const csrf = await this.request("/api/auth/csrf");
        const { csrfToken } = await csrf.json();

        await this.request("/api/auth/callback/credentials", {
            method: "POST",
            headers: {
                "Content-Type":
                    "application/x-www-form-urlencoded",
                "X-Auth-Return-Redirect": "1"
            },
            body: new URLSearchParams({
                csrfToken,
                email,
                password,
                callbackUrl: base + "/dashboard"
            })
        });

        const response = await this.request("/api/auth/session");
        const session = await response.json();

        assert.equal(session.user?.email,email);
    }

    async inventory(workspace) {
        return this.request(
            "/api/artifacts?workspaceId=" + workspace
        );
    }

    async upload(
        workspace,
        filename = "acceptance.txt",
        content = "Direct Drop harmless HTTP acceptance",
        origin = base
    ) {
        const form = new FormData();

        form.append(
            "file",
            new Blob([content], {
                type: "application/octet-stream"
            }),
            filename
        );

        return this.request(
            "/api/artifacts/upload?workspaceId=" + workspace,
            {
                method: "POST",
                headers: { origin },
                body: form
            }
        );
    }
}

async function expectStatus(response,status,label) {
    const body = await response.text();

    assert.equal(
        response.status,
        status,
        label + ": " + body.slice(0,500)
    );

    console.log(label + ": PASS");

    return body ? JSON.parse(body) : null;
}

async function main() {
    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    const users = Array.from(
        { length: 3 },
        () => crypto.randomUUID()
    );

    const workspaces = [
        crypto.randomUUID(),
        crypto.randomUUID()
    ];

    const artifact = crypto.randomUUID();
    const emails = users.map(
        id => id + "@example.invalid"
    );

    const password = crypto.randomBytes(24).toString("hex");
    const hash = await bcrypt.hash(password,12);

    function path(workspace, state = false) {
        return "/api/shares" +
            (state ? "/state" : "") +
            "?workspaceId=" + workspace;
    }

    function post(session, workspace, body, state = false, origin = base) {
        return session.request(path(workspace,state), {
            method: "POST",
            headers: {
                "content-type": "application/json",
                origin
            },
            body: JSON.stringify(body)
        });
    }

    const input = {
        title: "Share HTTP acceptance",
        description: "Harmless acceptance fixture",
        accessMode: "password",
        password: "Acceptance-password-123",
        expiresAt: new Date(
            Date.now() + 86400000
        ).toISOString(),
        artifactIds: [artifact]
    };

    try {
        for (let i = 0; i < users.length; i++) {
            await db.query(`
                INSERT INTO users(
                    id,email,password_hash,display_name
                ) VALUES($1,$2,$3,$4)
            `, [
                users[i],
                emails[i],
                hash,
                "Share HTTP Acceptance"
            ]);
        }

        for (const workspace of workspaces) {
            await db.query(`
                INSERT INTO workspaces(id,name,slug)
                VALUES($1,$2,$3)
            `, [
                workspace,
                "Share HTTP Acceptance",
                workspace
            ]);
        }

        await db.query(`
            INSERT INTO workspace_members(
                workspace_id,user_id,role
            ) VALUES
                ($1,$2,'owner'),
                ($3,$4,'owner'),
                ($1,$5,'member')
        `, [
            workspaces[0],
            users[0],
            workspaces[1],
            users[1],
            users[2]
        ]);

        await db.query(`
            INSERT INTO artifacts(
                id,workspace_id,created_by,
                filename,object_key,content_type,
                size_bytes,sha256
            ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        `, [
            artifact,
            workspaces[0],
            users[0],
            "acceptance.txt",
            "test/" + crypto.randomUUID(),
            "text/plain",
            3,
            "a".repeat(64)
        ]);

        console.log("ISOLATED SHARE TEST DATA CREATED");

        const anonymous = new Session();
        const owner = new Session();
        const outsider = new Session();
        const member = new Session();

        await expectStatus(
            await anonymous.request(path(workspaces[0])),
            401,
            "ANONYMOUS SHARE INVENTORY DENIED"
        );

        await expectStatus(
            await post(anonymous,workspaces[0],input),
            401,
            "ANONYMOUS SHARE CREATION DENIED"
        );

        await owner.login(emails[0],password);
        await outsider.login(emails[1],password);
        await member.login(emails[2],password);

        console.log("TEST ACCOUNT AUTHENTICATION: PASS");

        await expectStatus(
            await outsider.request(path(workspaces[0])),
            403,
            "CROSS-WORKSPACE INVENTORY DENIED"
        );

        await expectStatus(
            await post(outsider,workspaces[0],input),
            403,
            "CROSS-WORKSPACE CREATION DENIED"
        );

        await expectStatus(
            await post(member,workspaces[0],input),
            403,
            "MEMBER SHARE CREATION DENIED"
        );

        await expectStatus(
            await post(
                owner,
                workspaces[0],
                input,
                false,
                "https://untrusted.example.invalid"
            ),
            403,
            "CROSS-ORIGIN MUTATION DENIED"
        );

        await expectStatus(
            await owner.request(path("invalid")),
            400,
            "INVALID WORKSPACE REJECTED"
        );

        await expectStatus(
            await post(owner,workspaces[0],{
                ...input,
                password: "123"
            }),
            400,
            "WEAK PASSWORD REJECTED"
        );

        await expectStatus(
            await post(owner,workspaces[0],{
                ...input,
                expiresAt: new Date(
                    Date.now()-60000
                ).toISOString()
            }),
            400,
            "EXPIRED CONFIGURATION REJECTED"
        );

        await expectStatus(
            await post(owner,workspaces[0],{
                ...input,
                artifactIds: [artifact,artifact]
            }),
            400,
            "DUPLICATE ARTIFACT REJECTED"
        );

        await expectStatus(
            await post(owner,workspaces[0],{
                ...input,
                distributionStatus: "approved"
            }),
            400,
            "UNEXPECTED APPROVAL PROPERTY REJECTED"
        );

        await expectStatus(
            await post(owner,workspaces[0],input),
            409,
            "QUARANTINED ARTIFACT SHARING DENIED"
        );

        await expectStatus(
            await post(owner,workspaces[0],{
                ...input,
                artifactIds: [crypto.randomUUID()]
            }),
            409,
            "UNKNOWN ARTIFACT SHARING DENIED"
        );

        await expectStatus(
            await post(outsider,workspaces[1],input),
            409,
            "CROSS-WORKSPACE ARTIFACT REJECTED"
        );

        const inventory = await expectStatus(
            await owner.request(path(workspaces[0])),
            200,
            "OWNER SHARE INVENTORY"
        );

        assert.deepEqual(inventory.shares,[]);

        const memberInventory = await expectStatus(
            await member.request(path(workspaces[0])),
            200,
            "MEMBER READ-ONLY INVENTORY"
        );

        assert.deepEqual(memberInventory.shares,[]);

        const stateInput = {
            shareId: crypto.randomUUID(),
            action: "revoke"
        };

        await expectStatus(
            await post(
                member,
                workspaces[0],
                stateInput,
                true
            ),
            403,
            "MEMBER REVOCATION DENIED"
        );

        await expectStatus(
            await post(
                outsider,
                workspaces[0],
                stateInput,
                true
            ),
            403,
            "CROSS-WORKSPACE REVOCATION DENIED"
        );

        await expectStatus(
            await post(
                owner,
                workspaces[0],
                stateInput,
                true
            ),
            404,
            "UNKNOWN SHARE REVOCATION REJECTED"
        );

        await expectStatus(
            await post(
                owner,
                workspaces[0],
                {
                    ...stateInput,
                    action: "invalid"
                },
                true
            ),
            400,
            "INVALID STATE ACTION REJECTED"
        );

        await expectStatus(
            await owner.request(path(workspaces[0]),{
                method: "POST",
                headers: {
                    origin: base,
                    "content-type": "application/json"
                },
                body: "{invalid-json"
            }),
            400,
            "MALFORMED JSON REJECTED"
        );

        await expectStatus(
            await owner.request(path(workspaces[0]),{
                method: "POST",
                headers: {
                    origin: base,
                    "content-type": "text/plain"
                },
                body: "invalid"
            }),
            415,
            "INVALID CONTENT TYPE REJECTED"
        );

        await expectStatus(
            await post(owner,workspaces[0],{
                ...input,
                description: "A".repeat(17000)
            }),
            413,
            "OVERSIZED JSON REJECTED"
        );

        const records = await db.query(`
            SELECT id
            FROM shares
            WHERE workspace_id=ANY($1::uuid[])
        `,[workspaces]);

        assert.equal(records.rowCount,0);

        console.log("FAILED REQUESTS CREATED NO SHARES: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [users[0]]
        );

        await expectStatus(
            await owner.request(path(workspaces[0])),
            401,
            "DISABLED ACCOUNT INVENTORY DENIED"
        );

        await expectStatus(
            await post(owner,workspaces[0],input),
            401,
            "DISABLED ACCOUNT MUTATION DENIED"
        );

        console.log("SHARE HTTP SECURITY ACCEPTANCE: PASS");

    } finally {
        try {
            await db.query(
                "DELETE FROM audit_events WHERE workspace_id=ANY($1::uuid[])",
                [workspaces]
            );

            await db.query(
                "DELETE FROM share_artifacts WHERE workspace_id=ANY($1::uuid[])",
                [workspaces]
            );

            await db.query(
                "DELETE FROM shares WHERE workspace_id=ANY($1::uuid[])",
                [workspaces]
            );

            await db.query(
                "DELETE FROM artifacts WHERE workspace_id=ANY($1::uuid[])",
                [workspaces]
            );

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

            console.log("TEMPORARY SHARE TEST DATA REMOVED");

        } finally {
            await db.end();
        }
    }
}

main().catch(error => {
    console.error(error.stack);

    if (error.cause) {
        console.error("ERROR CAUSE:",error.cause);
    }

    process.exitCode = 1;
});