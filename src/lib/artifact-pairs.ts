import { z } from "zod";
import { db } from "./db";

export type ArtifactPair = {
    id: string;
    workspace_id: string;
    name: string;
    exe_artifact_id: string;
    dll_artifact_id: string;
    exe_filename: string;
    dll_filename: string;
    created_by: string | null;
    created_at: string;
};

export class ArtifactPairError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
    }
}

const uuid = z.string().uuid();

/**
 * Create a pair linking two existing artifacts in the same workspace.
 * Both artifacts must belong to the workspace; the pair refuses otherwise.
 * Name is unique per workspace (UNIQUE constraint in the DB; we map the
 * collision to a 409 with a clear message rather than a raw pg error).
 */
export async function createPair(
    userId: string,
    workspaceId: string,
    input: { name: string; exeArtifactId: string; dllArtifactId: string }
): Promise<ArtifactPair> {
    uuid.parse(userId);
    uuid.parse(workspaceId);
    uuid.parse(input.exeArtifactId);
    uuid.parse(input.dllArtifactId);

    if (input.exeArtifactId === input.dllArtifactId) {
        throw new ArtifactPairError(400, "EXE and DLL must be different artifacts.");
    }
    const name = input.name.trim();
    if (!name || name.length > 120) {
        throw new ArtifactPairError(400, "Pair name is required (1–120 chars).");
    }

    const client = await db.connect();
    try {
        await client.query("BEGIN");

        // Both artifacts must be in the same workspace and belong to the caller's workspace.
        const found = await client.query(
            `SELECT id, filename
               FROM artifacts
              WHERE workspace_id = $1
                AND id = ANY($2::uuid[])`,
            [workspaceId, [input.exeArtifactId, input.dllArtifactId]]
        );
        if (found.rowCount !== 2) {
            throw new ArtifactPairError(404, "Both artifacts must exist in this workspace.");
        }

        let inserted;
        try {
            inserted = await client.query(
                `INSERT INTO artifact_pairs
                    (workspace_id, exe_artifact_id, dll_artifact_id, name, created_by)
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING id, workspace_id, name, exe_artifact_id, dll_artifact_id,
                           created_by, created_at`,
                [workspaceId, input.exeArtifactId, input.dllArtifactId, name, userId]
            );
        } catch (e: unknown) {
            const err = e as { code?: string };
            if (err.code === "23505") {
                throw new ArtifactPairError(409, "A pair with that name already exists.");
            }
            throw e;
        }

        await client.query("COMMIT");

        const row = inserted.rows[0];
        const exe = found.rows.find((r: { id: string }) => r.id === input.exeArtifactId);
        const dll = found.rows.find((r: { id: string }) => r.id === input.dllArtifactId);

        return {
            id: String(row.id),
            workspace_id: String(row.workspace_id),
            name: String(row.name),
            exe_artifact_id: String(row.exe_artifact_id),
            dll_artifact_id: String(row.dll_artifact_id),
            exe_filename: String(exe?.filename ?? ""),
            dll_filename: String(dll?.filename ?? ""),
            created_by: row.created_by ? String(row.created_by) : null,
            created_at: String(row.created_at),
        };
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

export async function listPairs(
    userId: string,
    workspaceId: string
): Promise<ArtifactPair[]> {
    uuid.parse(userId);
    uuid.parse(workspaceId);

    const result = await db.query(
        `SELECT p.id, p.workspace_id, p.name, p.exe_artifact_id, p.dll_artifact_id,
                p.created_by, p.created_at,
                ea.filename AS exe_filename,
                da.filename AS dll_filename
           FROM artifact_pairs p
           JOIN artifacts ea ON ea.id = p.exe_artifact_id
           JOIN artifacts da ON da.id = p.dll_artifact_id
          WHERE p.workspace_id = $1
          ORDER BY p.created_at DESC`,
        [workspaceId]
    );

    return result.rows.map((row: Record<string, unknown>) => ({
        id: String(row.id),
        workspace_id: String(row.workspace_id),
        name: String(row.name),
        exe_artifact_id: String(row.exe_artifact_id),
        dll_artifact_id: String(row.dll_artifact_id),
        exe_filename: String(row.exe_filename),
        dll_filename: String(row.dll_filename),
        created_by: row.created_by ? String(row.created_by) : null,
        created_at: String(row.created_at),
    }));
}

export async function getPair(
    workspaceId: string,
    pairId: string
): Promise<ArtifactPair | null> {
    uuid.parse(workspaceId);
    uuid.parse(pairId);

    const result = await db.query(
        `SELECT p.id, p.workspace_id, p.name, p.exe_artifact_id, p.dll_artifact_id,
                p.created_by, p.created_at,
                ea.filename AS exe_filename,
                da.filename AS dll_filename
           FROM artifact_pairs p
           JOIN artifacts ea ON ea.id = p.exe_artifact_id
           JOIN artifacts da ON da.id = p.dll_artifact_id
          WHERE p.workspace_id = $1
            AND p.id = $2
          LIMIT 1`,
        [workspaceId, pairId]
    );

    const row = result.rows[0];
    if (!row) return null;
    return {
        id: String(row.id),
        workspace_id: String(row.workspace_id),
        name: String(row.name),
        exe_artifact_id: String(row.exe_artifact_id),
        dll_artifact_id: String(row.dll_artifact_id),
        exe_filename: String(row.exe_filename),
        dll_filename: String(row.dll_filename),
        created_by: row.created_by ? String(row.created_by) : null,
        created_at: String(row.created_at),
    };
}