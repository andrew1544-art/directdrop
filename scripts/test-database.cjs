const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
const bcrypt = require("bcryptjs");

async function main() {
    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    async function rejectConstraint(sql, params, code) {
        await db.query("SAVEPOINT expected_failure");

        let rejected = false;

        try {
            await db.query(sql, params);
        } catch (error) {
            assert.equal(error.code, code);
            rejected = true;
        } finally {
            await db.query("ROLLBACK TO SAVEPOINT expected_failure");
            await db.query("RELEASE SAVEPOINT expected_failure");
        }

        assert.ok(rejected, "Expected database rejection");
    }

    try {
        await db.query("BEGIN");

        const uid = crypto.randomUUID();
        const wa = crypto.randomUUID();
        const wb = crypto.randomUUID();
        const artifact = crypto.randomUUID();
        const share = crypto.randomUUID();

        const password = crypto.randomBytes(32).toString("hex");
        const hash = await bcrypt.hash(password, 12);

        assert.ok(await bcrypt.compare(password, hash));
        assert.ok(!(await bcrypt.compare("incorrect", hash)));

        console.log("PASSWORD HASHING: PASS");

        await db.query(`
            INSERT INTO users(id,email,password_hash,display_name)
            VALUES($1,$2,$3,$4)
        `, [uid, uid + "@example.invalid", hash, "Test User"]);

        for (const id of [wa, wb]) {
            await db.query(`
                INSERT INTO workspaces(id,name,slug)
                VALUES($1,$2,$3)
            `, [id, "Test Workspace", id]);
        }

        await db.query(`
            INSERT INTO workspace_members(workspace_id,user_id,role)
            VALUES($1,$2,'owner')
        `, [wa, uid]);

        console.log("USER AND WORKSPACE CREATION: PASS");

        await rejectConstraint(`
            INSERT INTO workspace_members(workspace_id,user_id,role)
            VALUES($1,$2,'superuser')
        `, [wb, uid], "23514");

        console.log("INVALID ROLE REJECTED: PASS");

        await db.query(`
            INSERT INTO artifacts(
                id,workspace_id,created_by,filename,
                object_key,content_type,size_bytes,sha256
            )
            VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        `, [
            artifact, wa, uid, "test.txt",
            "acceptance/" + artifact,
            "text/plain", 10, "a".repeat(64)
        ]);

        const status = await db.query(`
            SELECT distribution_status,scan_status
            FROM artifacts WHERE id=$1
        `, [artifact]);

        assert.equal(
            status.rows[0].distribution_status,
            "quarantined"
        );

        assert.equal(status.rows[0].scan_status, "pending");

        console.log("DEFAULT QUARANTINE: PASS");

        await rejectConstraint(`
            UPDATE artifacts
            SET distribution_status='approved'
            WHERE id=$1
        `, [artifact], "23514");

        console.log("UNVERIFIED APPROVAL REJECTED: PASS");

        await rejectConstraint(`
            INSERT INTO shares(
                workspace_id,created_by,public_id,title,access_mode
            )
            VALUES($1,$2,$3,'Unauthorized','public')
        `, [wb, uid, crypto.randomUUID()], "23503");

        console.log("NON-MEMBER SHARE CREATION REJECTED: PASS");

        await db.query(`
            INSERT INTO shares(
                id,workspace_id,created_by,public_id,title,access_mode
            )
            VALUES($1,$2,$3,$4,'Acceptance','public')
        `, [share, wa, uid, crypto.randomUUID()]);

        await rejectConstraint(`
            INSERT INTO share_artifacts(
                workspace_id,share_id,artifact_id
            )
            VALUES($1,$2,$3)
        `, [wb, share, artifact], "23503");

        console.log("CROSS-WORKSPACE REFERENCE REJECTED: PASS");

        await db.query(`
            INSERT INTO share_artifacts(
                workspace_id,share_id,artifact_id
            )
            VALUES($1,$2,$3)
        `, [wa, share, artifact]);

        console.log("VALID WORKSPACE REFERENCE: PASS");

        await db.query(`
            UPDATE shares
            SET revoked_at=NOW()
            WHERE id=$1
        `, [share]);

        const revoked = await db.query(`
            SELECT revoked_at FROM shares WHERE id=$1
        `, [share]);

        assert.ok(revoked.rows[0].revoked_at);

        console.log("REVOCATION PERSISTENCE: PASS");

        await db.query("ROLLBACK");

        const cleanup = await db.query(
            "SELECT id FROM users WHERE id=$1",
            [uid]
        );

        assert.equal(cleanup.rowCount, 0);

        console.log("TEST DATA CLEANUP: PASS");
    } catch (error) {
        await db.query("ROLLBACK");
        throw error;
    } finally {
        await db.end();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});