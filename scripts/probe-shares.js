const fs = require("fs");
const path = require("path");

process.chdir("C:/dev/directdrop");
const envText = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
const m = envText.match(/^DATABASE_URL=(.+)$/m);
if (!m) { console.error("DATABASE_URL not found in .env.local"); process.exit(1); }
const connectionString = m[1].trim();

const { Pool } = require("pg");
const pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false } });

(async () => {
  try {
    // 1. Constraints on shares
    console.log("\n=== shares constraints ===");
    const cons = await pool.query(`
      SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
      WHERE conrelid = 'shares'::regclass
      ORDER BY conname
    `);
    console.table(cons.rows);

    // 2. Columns on shares
    console.log("\n=== shares columns ===");
    const cols = await pool.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'shares'
      ORDER BY ordinal_position
    `);
    console.table(cols.rows);

    // 3. Any themes rows the app might be referencing
    console.log("\n=== themes (first 5) ===");
    const themes = await pool.query(`
      SELECT id, workspace_id, name, created_at
      FROM themes
      ORDER BY created_at DESC
      LIMIT 5
    `).catch(e => ({ rows: [], error: e.message }));
    if (themes.error) console.log("themes query failed:", themes.error);
    else console.table(themes.rows);

    // 4. Recent artifacts (to verify big-test.exe and libcurl.dll exist + status)
    console.log("\n=== recent artifacts ===");
    const arts = await pool.query(`
      SELECT id, workspace_id, filename, scan_status, distribution_status, signature_status, size
      FROM artifacts
      ORDER BY created_at DESC
      LIMIT 8
    `).catch(e => ({ rows: [], error: e.message }));
    if (arts.error) console.log("artifacts query failed:", arts.error);
    else console.table(arts.rows);
  } catch (err) {
    console.error("\nUNCAUGHT:", err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();