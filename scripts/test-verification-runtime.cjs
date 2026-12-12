const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

const {
    S3Client,
    DeleteObjectCommand,
    PutObjectCommand
} = require("@aws-sdk/client-s3");

const base = process.env.APP_URL;

function session() {
    const cookies = new Map();

    return async (path, options = {}) => {
        const headers = new Headers(options.headers);
        headers.set("connection", "close");

        if (cookies.size) {
            headers.set("cookie",
                [...cookies].map(([k,v]) => `${k}=${v}`).join("; ")
            );
        }

        const response = await fetch(base + path, {
            ...options,
            headers,
            redirect: "manual"
        });

        for (const cookie of response.headers.getSetCookie()) {
            const first = cookie.split(";")[0];
            const index = first.indexOf("=");

            cookies.set(
                first.slice(0,index),
                first.slice(index+1)
            );
        }

        return response;
    };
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

    const owner = randomUUID();
    const member = randomUUID();
    const workspace = randomUUID();
    const artifact = randomUUID();

    const email = owner + "@example.invalid";
    const memberEmail = member + "@example.invalid";

    const password = randomUUID() + "!Aa9";
    const hash = await bcrypt.hash(password,12);

    const data = Buffer.from("Direct Drop harmless verification fixture");

    const digest = createHash("sha256")
        .update(data).digest("hex");

    const key = `workspaces/${workspace}/quarantine/${randomUUID()}`;

    const bucket = process.env.S3_BUCKET;

    await db.connect();

    async function login(address) {
        const request = session();

        const csrf = await request("/api/auth/csrf");
        const { csrfToken } = await csrf.json();

        await request("/api/auth/callback/credentials", {
            method: "POST",
            headers: {
                "content-type": "application/x-www-form-urlencoded",
                "x-auth-return-redirect": "1",
                origin: base
            },
            body: new URLSearchParams({
                csrfToken,
                email: address,
                password,
                callbackUrl: base + "/dashboard"
            })
        });

        const response = await request("/api/auth/session");
        const result = await response.json();

        assert.equal(result.user?.email,address);

        return request;
    }

    async function verify(
        request,
        workspaceId,
        body,
        expected,
        label,
        origin = base,
        contentType = "application/json"
    ) {
        const response = await request(
            "/api/artifacts/verify?workspaceId=" + workspaceId,
            {
                method: "POST",
                headers: {
                    origin,
                    "content-type": contentType
                },
                body: typeof body === "string"
                    ? body
                    : JSON.stringify(body)
            }
        );

        const result = await response.json();

        assert.equal(
            response.status,
            expected,
            label + ": " + JSON.stringify(result)
        );

        assert.match(
            response.headers.get("cache-control") || "",
            /no-store/
        );

        console.log(label + ": PASS");

        return result;
    }

    try {
        await db.query(
            `INSERT INTO users(
                id,email,password_hash,display_name
             ) VALUES
                ($1,$2,$3,'Verification Owner'),
                ($4,$5,$3,'Verification Member')`,
            [owner,email,hash,member,memberEmail]
        );

        await db.query(
            `INSERT INTO workspaces(id,name,slug)
             VALUES($1,'Verification Acceptance',$2)`,
            [workspace,workspace]
        );

        await db.query(
            `INSERT INTO workspace_members(
                workspace_id,user_id,role
             ) VALUES
                ($1,$2,'owner'),
                ($1,$3,'member')`,
            [workspace,owner,member]
        );

        await s3.send(new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: data,
            ContentType: "text/plain"
        }));

        await db.query(
            `INSERT INTO artifacts(
                id,workspace_id,created_by,
                filename,object_key,content_type,
                size_bytes,sha256
             ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
                artifact,
                workspace,
                owner,
                "verification-fixture.txt",
                key,
                "text/plain",
                data.length,
                digest
            ]
        );

        const anonymous = session();
        const admin = await login(email);
        const regular = await login(memberEmail);

        console.log("TEST ACCOUNT AUTHENTICATION: PASS");

        const body = { artifactId: artifact };

        await verify(
            anonymous,workspace,body,401,
            "ANONYMOUS ACCESS REJECTED"
        );

        await verify(
            regular,workspace,body,403,
            "MEMBER ACCESS REJECTED"
        );

        await verify(
            admin,randomUUID(),body,403,
            "CROSS-WORKSPACE ACCESS REJECTED"
        );

        await verify(
            admin,workspace,body,403,
            "CROSS-ORIGIN ACCESS REJECTED",
            "https://example.invalid"
        );

        await verify(
            admin,"invalid",body,400,
            "INVALID WORKSPACE REJECTED"
        );

        await verify(
            admin,workspace,{artifactId:"invalid"},400,
            "INVALID ARTIFACT REJECTED"
        );

        await verify(
            admin,workspace,{...body,approved:true},400,
            "UNEXPECTED APPROVAL PROPERTY REJECTED"
        );

        await verify(
            admin,workspace,"{invalid",400,
            "MALFORMED JSON REJECTED"
        );

        await verify(
            admin,workspace,body,415,
            "INVALID CONTENT TYPE REJECTED",
            base,"text/plain"
        );

        const verified = await verify(
            admin,workspace,body,200,
            "STORED ARTIFACT HTTP VERIFICATION"
        );

        assert.equal(verified.integrity,"verified");
        assert.equal(verified.approvalChanged,false);
        assert.equal(
            verified.publisherVerification,
            "not_evaluated"
        );

        const modified = Buffer.from(data);
        modified[0] ^= 1;

        await s3.send(new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: modified
        }));

        const mismatch = await verify(
            admin,workspace,body,200,
            "MODIFIED ARTIFACT HTTP RESPONSE"
        );

        assert.equal(mismatch.integrity,"mismatch");

        console.log("HTTP TAMPER DETECTION: PASS");

        await s3.send(new DeleteObjectCommand({
            Bucket: bucket,
            Key: key
        }));

        const missing = await verify(
            admin,workspace,body,200,
            "MISSING OBJECT HTTP RESPONSE"
        );

        assert.equal(missing.integrity,"unavailable");

        const unknown = await verify(
            admin,workspace,
            {artifactId:randomUUID()},200,
            "UNKNOWN ARTIFACT HANDLED"
        );

        assert.equal(unknown.integrity,"unavailable");

        const record = await db.query(
            `SELECT distribution_status,signature_status
             FROM artifacts WHERE id=$1`,
            [artifact]
        );

        assert.equal(
            record.rows[0].distribution_status,
            "quarantined"
        );

        assert.equal(
            record.rows[0].signature_status,
            "pending"
        );

        console.log("QUARANTINE PRESERVATION: PASS");

        await db.query(
            "UPDATE users SET disabled=TRUE WHERE id=$1",
            [owner]
        );

        await verify(
            admin,workspace,body,401,
            "DISABLED ACCOUNT REJECTED"
        );

    } finally {
        try {
            await s3.send(new DeleteObjectCommand({
                Bucket: bucket,
                Key: key
            }));
        } finally {
            try {
                await db.query(
                    "DELETE FROM artifacts WHERE workspace_id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM audit_events WHERE workspace_id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM workspace_members WHERE workspace_id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM workspaces WHERE id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM users WHERE id=ANY($1::uuid[])",
                    [[owner,member]]
                );

                console.log("TEMPORARY TEST DATA CLEANUP: PASS");
            } finally {
                s3.destroy();
                await db.end();
            }
        }
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});