const assert = require("node:assert/strict");

const {
    randomUUID,
    generateKeyPairSync,
    createHash
} = require("node:crypto");

const { Client } = require("pg");

async function main() {
    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    const owner = randomUUID();
    const outsider = randomUUID();
    const workspace = randomUUID();
    const otherWorkspace = randomUUID();

    const keyPair = generateKeyPairSync("ed25519");

    const publicPem = keyPair.publicKey.export({
        type:"spki",
        format:"pem"
    }).toString();

    const fingerprint = createHash("sha256")
        .update(keyPair.publicKey.export({
            type:"spki",
            format:"der"
        }))
        .digest("hex");

    async function rejected(sql,params,label) {
        await db.query("SAVEPOINT rejection_test");

        let failure;

        try {
            await db.query(sql,params);
        } catch (error) {
            failure = error;
        } finally {
            await db.query(
                "ROLLBACK TO SAVEPOINT rejection_test"
            );

            await db.query(
                "RELEASE SAVEPOINT rejection_test"
            );
        }

        assert.ok(failure,label);

        assert.ok(
            ["23503","23505","23514"].includes(failure.code),
            `${label}: unexpected error ${failure.code}`
        );

        console.log(label + ": PASS");
    }

    try {
        await db.query("BEGIN");

        await db.query(
            `INSERT INTO users(
                id,email,password_hash,display_name
             ) VALUES
                ($1,$2,'test-only','Registry Owner'),
                ($3,$4,'test-only','Registry Outsider')`,
            [
                owner,
                owner + "@example.invalid",
                outsider,
                outsider + "@example.invalid"
            ]
        );

        await db.query(
            `INSERT INTO workspaces(id,name,slug)
             VALUES
                ($1,'Registry A',$3),
                ($2,'Registry B',$4)`,
            [
                workspace,
                otherWorkspace,
                workspace,
                otherWorkspace
            ]
        );

        await db.query(
            `INSERT INTO workspace_members(
                workspace_id,user_id,role
             ) VALUES
                ($1,$2,'owner'),
                ($3,$4,'owner')`,
            [
                workspace,
                owner,
                otherWorkspace,
                outsider
            ]
        );

        const insert = `
            INSERT INTO publisher_keys(
                workspace_id,
                publisher_name,
                fingerprint,
                public_key_pem,
                created_by
            )
            VALUES($1,$2,$3,$4,$5)
            RETURNING id,status
        `;

        const created = await db.query(insert,[
            workspace,
            "Temporary test publisher",
            fingerprint,
            publicPem,
            owner
        ]);

        const publisherId = created.rows[0].id;

        assert.equal(
            created.rows[0].status,
            "pending"
        );

        console.log("DEFAULT PUBLISHER STATUS PENDING: PASS");

        await rejected(insert,[
            workspace,
            "Duplicate publisher",
            fingerprint,
            publicPem,
            owner
        ],"DUPLICATE FINGERPRINT REJECTED");

        await rejected(insert,[
            workspace,
            "Cross-workspace publisher",
            "a".repeat(64),
            publicPem,
            outsider
        ],"CROSS-WORKSPACE CREATOR REJECTED");

        await rejected(insert,[
            workspace,
            "Invalid fingerprint",
            "invalid",
            publicPem,
            owner
        ],"INVALID FINGERPRINT REJECTED");

        await rejected(insert,[
            workspace,
            "Invalid key",
            "b".repeat(64),
            "not-a-public-key",
            owner
        ],"INVALID KEY FORMAT REJECTED");

        await rejected(
            `UPDATE publisher_keys
             SET status='authorized'
             WHERE id=$1`,
            [publisherId],
            "AUTHORIZATION WITHOUT EVIDENCE REJECTED"
        );

        await rejected(
            `UPDATE publisher_keys
             SET status='authorized',
                 authorized_by=$2,
                 authorized_at=NOW()
             WHERE id=$1`,
            [publisherId,outsider],
            "CROSS-WORKSPACE AUTHORIZER REJECTED"
        );

        await rejected(
            `UPDATE publisher_keys
             SET status='revoked'
             WHERE id=$1`,
            [publisherId],
            "REVOCATION WITHOUT ACTOR REJECTED"
        );

        const record = await db.query(
            `SELECT status,fingerprint,public_key_pem
             FROM publisher_keys
             WHERE id=$1`,
            [publisherId]
        );

        assert.equal(record.rows[0].status,"pending");

        assert.equal(
            record.rows[0].fingerprint,
            fingerprint
        );

        assert.equal(
            record.rows[0].public_key_pem,
            publicPem
        );

        console.log("PUBLIC KEY PERSISTENCE: PASS");
        console.log("PENDING STATUS PRESERVATION: PASS");

        await db.query("ROLLBACK");

        const remaining = await db.query(
            `SELECT COUNT(*)::int AS count
             FROM publisher_keys WHERE id=$1`,
            [publisherId]
        );

        assert.equal(remaining.rows[0].count,0);

        console.log("TEMPORARY REGISTRY CLEANUP: PASS");

    } catch (error) {
        await db.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        await db.end();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});