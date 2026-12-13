import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { createPair, listPairs, getPair, ArtifactPairError } from "./artifact-pairs";

// Integration test against the local Docker Postgres (same pattern as the
// other *.test.ts files that touch the DB). Each test seeds its own
// workspace + user + artifacts and cleans up afterward.

type Seeded = {
  userId: string;
  workspaceId: string;
  exeId: string;
  dllId: string;
};

async function seedWorkspace(): Promise<Seeded> {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const exeId = randomUUID();
  const dllId = randomUUID();

  await db.query(
    `INSERT INTO users (id, email, password_hash, display_name)
     VALUES ($1, $2, 'x', 'test')`,
    [userId, `test-${userId}@example.com`]
  );
  await db.query(
    `INSERT INTO workspaces (id, name, slug) VALUES ($1, $2, $3)`,
    [workspaceId, `ws-${workspaceId}`, `slug-${workspaceId}`]
  );
  await db.query(
    `INSERT INTO workspace_members (workspace_id, user_id, role)
     VALUES ($1, $2, 'owner')`,
    [workspaceId, userId]
  );

  for (const [id, filename] of [[exeId, "tiny.exe"], [dllId, "libcurl.dll"]] as const) {
    await db.query(
      `INSERT INTO artifacts
         (id, workspace_id, created_by, filename, object_key, content_type,
          size_bytes, sha256, signature_status, scan_status, distribution_status)
       VALUES ($1,$2,$3,$4,$5,'application/octet-stream',1024,repeat('a',64),
               'unsigned','skipped','approved')`,
      [id, workspaceId, userId, filename, `workspaces/${workspaceId}/quarantine/${id}`]
    );
  }

  return { userId, workspaceId, exeId, dllId };
}

async function cleanup(seeded: Seeded | undefined) {
  if (!seeded) return;
  await db.query(`DELETE FROM artifact_pairs WHERE workspace_id = $1`, [seeded.workspaceId]);
  await db.query(`DELETE FROM share_artifacts WHERE workspace_id = $1`, [seeded.workspaceId]);
  await db.query(`DELETE FROM shares WHERE workspace_id = $1`, [seeded.workspaceId]);
  await db.query(`DELETE FROM artifacts WHERE workspace_id = $1`, [seeded.workspaceId]);
  await db.query(`DELETE FROM workspace_members WHERE workspace_id = $1`, [seeded.workspaceId]);
  await db.query(`DELETE FROM workspaces WHERE id = $1`, [seeded.workspaceId]);
  await db.query(`DELETE FROM users WHERE id = $1`, [seeded.userId]);
}

describe("artifact_pairs", () => {
  let seeded: Seeded;

  beforeEach(async () => {
    seeded = await seedWorkspace();
  });

  afterEach(async () => {
    await cleanup(seeded);
  });

  it("createPair persists and returns filenames", async () => {
    const pair = await createPair(seeded.userId, seeded.workspaceId, {
      name: "test-pair",
      exeArtifactId: seeded.exeId,
      dllArtifactId: seeded.dllId,
    });
    expect(pair.name).toBe("test-pair");
    expect(pair.exe_filename).toBe("tiny.exe");
    expect(pair.dll_filename).toBe("libcurl.dll");
    expect(pair.exe_artifact_id).toBe(seeded.exeId);
    expect(pair.dll_artifact_id).toBe(seeded.dllId);
  });

  it("listPairs returns the created pair", async () => {
    await createPair(seeded.userId, seeded.workspaceId, {
      name: "list-test",
      exeArtifactId: seeded.exeId,
      dllArtifactId: seeded.dllId,
    });
    const pairs = await listPairs(seeded.userId, seeded.workspaceId);
    expect(pairs.length).toBe(1);
    expect(pairs[0].name).toBe("list-test");
  });

  it("rejects duplicate name with 409", async () => {
    await createPair(seeded.userId, seeded.workspaceId, {
      name: "dup",
      exeArtifactId: seeded.exeId,
      dllArtifactId: seeded.dllId,
    });
    await expect(
      createPair(seeded.userId, seeded.workspaceId, {
        name: "dup",
        exeArtifactId: seeded.exeId,
        dllArtifactId: seeded.dllId,
      })
    ).rejects.toMatchObject({ status: 409 });
  });

  it("rejects artifacts from another workspace", async () => {
    const other = await seedWorkspace();
    try {
      await expect(
        createPair(other.userId, other.workspaceId, {
          name: "cross",
          exeArtifactId: seeded.exeId,
          dllArtifactId: seeded.dllId,
        })
      ).rejects.toBeInstanceOf(ArtifactPairError);
    } finally {
      await cleanup(other);
    }
  });

  it("getPair returns null for wrong workspace", async () => {
    const pair = await createPair(seeded.userId, seeded.workspaceId, {
      name: "get-test",
      exeArtifactId: seeded.exeId,
      dllArtifactId: seeded.dllId,
    });
    const other = await seedWorkspace();
    try {
      const got = await getPair(other.workspaceId, pair.id);
      expect(got).toBeNull();
    } finally {
      await cleanup(other);
    }
  });
});