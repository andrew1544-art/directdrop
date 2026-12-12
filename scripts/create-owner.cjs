const { Client } = require("pg");
const bcrypt = require("bcryptjs");

async function main() {
    const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
    const password = process.env.OWNER_PASSWORD;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Valid owner email required.");
    }

    if (
        !password ||
        password.length < 14 ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        throw new Error("Password must contain at least 14 characters and at most 72 UTF-8 bytes.");
    }

    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    try {
        await db.query("BEGIN");

        const existing = await db.query(
            "SELECT id FROM users WHERE email=$1",
            [email]
        );

        if (existing.rowCount) {
            throw new Error("Account already exists.");
        }

        const hash = await bcrypt.hash(password, 12);

        const user = await db.query(`
            INSERT INTO users(email,password_hash,display_name)
            VALUES($1,$2,'Administrator')
            RETURNING id
        `, [email, hash]);

        const workspace = await db.query(`
            INSERT INTO workspaces(name,slug)
            VALUES('Direct Drop','directdrop')
            RETURNING id
        `);

        await db.query(`
            INSERT INTO workspace_members(workspace_id,user_id,role)
            VALUES($1,$2,'owner')
        `, [
            workspace.rows[0].id,
            user.rows[0].id
        ]);

        await db.query("COMMIT");

        console.log("OWNER ACCOUNT: CREATED");
        console.log("WORKSPACE: CREATED");
        console.log("OWNER MEMBERSHIP: CREATED");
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