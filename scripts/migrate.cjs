const fs = require("node:fs");
const crypto = require("node:crypto");
const { Client } = require("pg");

async function main() {
    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    try {
        await db.query("BEGIN");

        await db.query(
            "SELECT pg_advisory_xact_lock(721603)"
        );

        await db.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                name TEXT PRIMARY KEY,
                checksum TEXT NOT NULL,
                applied_at TIMESTAMPTZ DEFAULT NOW()
            )
        `);

        const directory = "database/migrations";

        const files = fs.readdirSync(directory)
            .filter(name => name.endsWith(".sql"))
            .sort();

        for (const name of files) {
            const sql = fs.readFileSync(
                directory + "/" + name,
                "utf8"
            );

            const checksum = crypto.createHash("sha256")
                .update(sql)
                .digest("hex");

            const existing = await db.query(
                "SELECT checksum FROM schema_migrations WHERE name=$1",
                [name]
            );

            if (existing.rowCount) {
                if (existing.rows[0].checksum !== checksum) {
                    throw new Error("Migration checksum mismatch: " + name);
                }

                console.log("ALREADY APPLIED:", name);
                continue;
            }

            await db.query(sql);

            await db.query(
                "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)",
                [name, checksum]
            );

            console.log("APPLIED:", name);
        }

        await db.query("COMMIT");
        console.log("MIGRATIONS: PASS");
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