const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

const {
    S3Client,
    GetObjectCommand,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");

const base = new URL(process.env.APP_URL || "http://127.0.0.1:3017").origin;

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

    const s3 = new S3Client({
        endpoint: process.env.S3_ENDPOINT,
        region: process.env.S3_REGION,
        forcePathStyle: true,
        credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
        }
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

    const emails = users.map(
        id => id + "@example.invalid"
    );

    const password = crypto.randomBytes(24).toString("hex");
    const hash = await bcrypt.hash(password,12);

    const content = "Direct Drop harmless HTTP acceptance";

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
                "HTTP Acceptance User"
            ]);
        }

        for (const workspace of workspaces) {
            await db.query(`
                INSERT INTO workspaces(id,name,slug)
                VALUES($1,$2,$3)
            `, [
                workspace,
                "HTTP Acceptance Workspace",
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

        console.log("ISOLATED TEST ACCOUNTS CREATED");

        const anonymous = new Session();

        await expectStatus(
            await anonymous.inventory(workspaces[0]),
            401,
            "ANONYMOUS INVENTORY DENIED"
        );

        await expectStatus(
            await anonymous.upload(workspaces[0]),
            401,
            "ANONYMOUS UPLOAD DENIED"
        );

        const ownerA = new Session();
        const ownerB = new Session();
        const member = new Session();

        await ownerA.login(emails[0],password);
        await ownerB.login(emails[1],password);
        await member.login(emails[2],password);

        console.log("TEST ACCOUNT AUTHENTICATION: PASS");

        await expectStatus(
            await ownerB.inventory(workspaces[0]),
            403,
            "CROSS-WORKSPACE INVENTORY DENIED"
        );

        await expectStatus(
            await ownerB.upload(workspaces[0]),
            403,
            "CROSS-WORKSPACE UPLOAD DENIED"
        );

        await expectStatus(
            await member.upload(workspaces[0]),
            403,
            "MEMBER UPLOAD DENIED"
        );

        await expectStatus(
            await ownerA.upload(
                workspaces[0],
                "acceptance.txt",
                content,
                "https://untrusted.example.invalid"
            ),
            403,
            "CROSS-ORIGIN UPLOAD DENIED"
        );

        await expectStatus(
            await ownerA.inventory("invalid"),
            400,
            "INVALID WORKSPACE REJECTED"
        );

        await expectStatus(
            await ownerA.upload(
                workspaces[0],
                "empty.txt",
                ""
            ),
            400,
            "EMPTY FILE REJECTED"
        );

        await expectStatus(
            await ownerA.upload(
                workspaces[0],
                "unsupported.bin",
                content
            ),
            400,
            "UNSUPPORTED EXTENSION REJECTED"
        );

        await expectStatus(
            await ownerA.upload(
                workspaces[0],
                "document.pdf",
                content
            ),
            415,
            "UNSUPPORTED UPLOAD FORMAT REJECTED"
        );

        await expectStatus(
            await ownerA.upload(
                workspaces[0],
                "oversized.txt",
                "A".repeat(4 * 1024 * 1024 + 1)
            ),
            413,
            "OVERSIZED REQUEST REJECTED"
        );

        const uploaded = await expectStatus(
            await ownerA.upload(workspaces[0]),
            201,
            "AUTHORIZED QUARANTINE UPLOAD"
        );

        const artifact = uploaded.artifact;

        assert.equal(artifact.filename,"acceptance.txt");
        assert.equal(artifact.scan_status,"clean");
        assert.equal(artifact.signature_status,"pending");
        assert.equal(
            artifact.distribution_status,
            "quarantined"
        );

        assert.equal(
            artifact.sha256,
            crypto.createHash("sha256")
                .update(content)
                .digest("hex")
        );

        assert.ok(!("object_key" in artifact));

        console.log("UPLOAD METADATA: PASS");
        console.log("UPLOAD SHA256: PASS");
        console.log("QUARANTINE ENFORCEMENT: PASS");

        const result = await db.query(`
            SELECT *
            FROM artifacts
            WHERE id=$1 AND workspace_id=$2
        `, [
            artifact.id,
            workspaces[0]
        ]);

        assert.equal(result.rowCount,1);

        const record = result.rows[0];

        assert.equal(record.created_by,users[0]);
        assert.equal(record.sha256,artifact.sha256);

        console.log("ARTIFACT DATABASE PERSISTENCE: PASS");

        const object = await s3.send(new GetObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: record.object_key
        }));

        const bytes = await object.Body.transformToByteArray();

        assert.equal(Buffer.from(bytes).toString(),content);

        console.log("PRIVATE OBJECT PERSISTENCE: PASS");

        const publicAttempt = await fetch(
            `${process.env.S3_ENDPOINT}/${process.env.S3_BUCKET}/${record.object_key}`
        );

        assert.ok(
            [401,403].includes(publicAttempt.status)
        );

        console.log("ANONYMOUS OBJECT ACCESS DENIED: PASS");

        const inventoryA = await expectStatus(
            await ownerA.inventory(workspaces[0]),
            200,
            "OWNER INVENTORY ACCESS"
        );

        assert.equal(inventoryA.artifacts.length,1);
        assert.equal(inventoryA.artifacts[0].id,artifact.id);
        assert.ok(
            !("object_key" in inventoryA.artifacts[0])
        );

        const inventoryB = await expectStatus(
            await ownerB.inventory(workspaces[1]),
            200,
            "SECOND WORKSPACE INVENTORY ACCESS"
        );

        assert.equal(inventoryB.artifacts.length,0);

        const memberInventory = await expectStatus(
            await member.inventory(workspaces[0]),
            200,
            "MEMBER READ-ONLY INVENTORY"
        );

        assert.equal(memberInventory.artifacts.length,1);

        console.log("INVENTORY WORKSPACE ISOLATION: PASS");
        console.log("PRIVATE STORAGE KEY PROTECTION: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [users[0]]
        );

        await expectStatus(
            await ownerA.inventory(workspaces[0]),
            401,
            "DISABLED ACCOUNT INVENTORY DENIED"
        );

        await expectStatus(
            await ownerA.upload(workspaces[0]),
            401,
            "DISABLED ACCOUNT UPLOAD DENIED"
        );

        console.log("HTTP RUNTIME ACCEPTANCE: PASS");

    } finally {
        try {
            const objects = await db.query(`
                SELECT object_key
                FROM artifacts
                WHERE workspace_id=ANY($1::uuid[])
            `,[workspaces]);

            for (const object of objects.rows) {
                await s3.send(new DeleteObjectCommand({
                    Bucket: process.env.S3_BUCKET,
                    Key: object.object_key
                }));
            }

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

            console.log("TEMPORARY TEST DATA REMOVED");

        } finally {
            s3.destroy();
            await db.end();
        }
    }
}

main().catch(error => {
    console.error(error.stack);
    if (error.cause) {
        console.error("NETWORK ERROR CAUSE:", error.cause);
    }
    process.exitCode = 1;
});