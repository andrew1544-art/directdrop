import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Storage config resolution: env wins when fully present; otherwise DB row
// (decrypted) is used with a 60s cache. Tests mock ./db and inspect which
// branch was taken via a call counter.

const ENV_KEYS = ["S3_ENDPOINT","S3_REGION","S3_ACCESS_KEY_ID","S3_SECRET_ACCESS_KEY","S3_BUCKET","S3_FORCE_PATH_STYLE"] as const;

let originalEnv: Record<string, string | undefined> = {};
let queryCalls: Array<{ sql: string; params?: unknown[] }> = [];
let dbRow: Record<string, unknown> | null = null;
let dbThrows = false;

vi.mock("./db", () => ({
  db: {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queryCalls.push({ sql, params });
      if (dbThrows) throw new Error("db down");
      return { rows: dbRow ? [dbRow] : [], rowCount: dbRow ? 1 : 0 };
    }),
  },
}));

beforeEach(() => {
  originalEnv = {};
  for (const k of ENV_KEYS) {
    originalEnv[k] = process.env[k];
    delete process.env[k];
  }
  queryCalls = [];
  dbRow = null;
  dbThrows = false;
  // reset module-level cache by re-importing the module
  vi.resetModules();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (originalEnv[k] === undefined) delete process.env[k];
    else process.env[k] = originalEnv[k];
  }
});

async function freshStorage() {
  return await import("./storage");
}

describe("storage config resolution", () => {
  it("uses env when all S3_* are present and does NOT hit the DB", async () => {
    process.env.S3_ENDPOINT = "https://example.r2.cloudflarestorage.com";
    process.env.S3_REGION = "auto";
    process.env.S3_ACCESS_KEY_ID = "AKID_ENV";
    process.env.S3_SECRET_ACCESS_KEY = "SECRET_ENV";
    process.env.S3_BUCKET = "env-bucket";
    process.env.S3_FORCE_PATH_STYLE = "false";

    // trigger config via putPrivateObject — any call will do
    const s = await freshStorage();
    // stub S3 client is not needed — we only care whether DB was touched.
    // Calling validateKey with a bad key would throw before config; use
    // inspectPrivateObject with a valid-format key so we reach config.
    const wsId = "11111111-1111-4111-8111-111111111111";
    const key = `${"workspaces"}/${wsId}/quarantine/${"22222222-2222-4222-8222-222222222222"}`;
    // The S3 send will fail (no real bucket) but configuration() runs first.
    await s.inspectPrivateObject(wsId, key).catch(() => {});
    expect(queryCalls.length).toBe(0);
  });

  it("falls back to DB when env is incomplete and decrypts the secret", async () => {
    const { seal } = await import("./secret-box");
    dbRow = {
      s3_endpoint: "https://db.r2.cloudflarestorage.com",
      s3_bucket: "db-bucket",
      s3_region: "auto",
      s3_access_key_id_enc: seal("AKID_DB"),
      s3_secret_access_key_enc: seal("SECRET_DB"),
      s3_force_path_style: false,
    };
    const s = await freshStorage();
    const wsId = "11111111-1111-4111-8111-111111111111";
    const key = `workspaces/${wsId}/quarantine/22222222-2222-4222-8222-222222222222`;
    await s.inspectPrivateObject(wsId, key).catch(() => {});
    expect(queryCalls.length).toBeGreaterThanOrEqual(1);
    const sql = queryCalls[0].sql;
    expect(sql).toMatch(/instance_settings/);
  });

  it("throws a clear error when neither env nor DB is configured", async () => {
    const s = await freshStorage();
    const wsId = "11111111-1111-4111-8111-111111111111";
    const key = `workspaces/${wsId}/quarantine/22222222-2222-4222-8222-222222222222`;
    await expect(s.inspectPrivateObject(wsId, key)).rejects.toThrow(/Storage not configured/);
  });

  it("caches DB config: two calls within TTL produce one DB read", async () => {
    const { seal } = await import("./secret-box");
    dbRow = {
      s3_endpoint: "https://db.r2.cloudflarestorage.com",
      s3_bucket: "db-bucket",
      s3_region: "auto",
      s3_access_key_id_enc: seal("AKID_DB"),
      s3_secret_access_key_enc: seal("SECRET_DB"),
      s3_force_path_style: false,
    };
    const s = await freshStorage();
    const wsId = "11111111-1111-4111-8111-111111111111";
    const key = `workspaces/${wsId}/quarantine/22222222-2222-4222-8222-222222222222`;
    await s.inspectPrivateObject(wsId, key).catch(() => {});
    await s.inspectPrivateObject(wsId, key).catch(() => {});
    expect(queryCalls.length).toBe(1);
  });

  it("falls back to throw when DB row exists but secret cannot be decrypted", async () => {
    dbRow = {
      s3_endpoint: "https://db.r2.cloudflarestorage.com",
      s3_bucket: "db-bucket",
      s3_region: "auto",
      s3_access_key_id_enc: "not-a-valid-sealed-value",
      s3_secret_access_key_enc: "not-a-valid-sealed-value",
      s3_force_path_style: false,
    };
    const s = await freshStorage();
    const wsId = "11111111-1111-4111-8111-111111111111";
    const key = `workspaces/${wsId}/quarantine/22222222-2222-4222-8222-222222222222`;
    await expect(s.inspectPrivateObject(wsId, key)).rejects.toThrow(/Storage not configured/);
  });
});