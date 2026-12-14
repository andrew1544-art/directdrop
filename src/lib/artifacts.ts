import { ShareError } from "./shares";
import { deletePrivateObject } from "./storage";
import { db } from "./db";
import { z } from "zod";

export async function artifactAccess(
    userId: string,
    workspaceId: string
) {
    z.string().uuid().parse(userId);
    z.string().uuid().parse(workspaceId);

    const result = await db.query(
        `SELECT m.role
         FROM workspace_members m
         JOIN users u ON u.id=m.user_id
         WHERE m.user_id=$1
           AND m.workspace_id=$2
           AND u.disabled=FALSE`,
        [userId, workspaceId]
    );

    return result.rows[0]?.role ?? null;
}

export async function listArtifacts(
    userId: string,
    workspaceId: string
) {
    const result = await db.query(
        `SELECT
            a.id,
            a.filename,
            a.content_type,
            a.size_bytes,
            a.sha256,
            a.publisher,
            a.signature_status,
            a.scan_status,
            a.distribution_status,
            a.created_at
         FROM artifacts a
         JOIN workspace_members m
           ON m.workspace_id=a.workspace_id
         JOIN users u ON u.id=m.user_id
         WHERE a.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
         ORDER BY a.created_at DESC
         LIMIT 100`,
        [workspaceId, userId]
    );

    return result.rows;
}

/**
 * Delete an artifact and everything that depends on it.
 *
 * Cascade order (matches the intent of the user's "delete = remove
 * the share links too" ask):
 *   1. Delete R2 object (fail fast if R2 unreachable — do not orphan a
 *      DB row that points to a missing object)
 *   2. Delete shares that reference this artifact (their download links
 *      would be broken otherwise)
 *   3. Delete share_artifacts rows for this artifact
 *   4. Delete the artifact row (FK cascade removes any artifact_pairs
 *      that reference it via exe_artifact_id or dll_artifact_id)
 *
 * The caller must own the workspace or be an admin.
 */
export async function deleteArtifact(
    userId: string,
    workspaceId: string,
    artifactId: string
): Promise<{ deletedShares: number }> {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(userId)) throw new ShareError(400, "Invalid user reference.");
    if (!uuidRe.test(workspaceId)) throw new ShareError(400, "Invalid workspace reference.");
    if (!uuidRe.test(artifactId)) throw new ShareError(400, "Invalid artifact reference.");

    // Load artifact metadata for R2 cleanup
    const row = await db.query(
        `SELECT a.id, a.object_key
         FROM artifacts a
         JOIN workspace_members m ON m.workspace_id = a.workspace_id AND m.user_id = $2
         JOIN users u ON u.id = m.user_id
         WHERE a.workspace_id = $1 AND a.id = $3
           AND m.role IN ('owner','admin') AND u.disabled = FALSE
         LIMIT 1`,
        [workspaceId, userId, artifactId]
    );
    if (row.rowCount !== 1) throw new ShareError(404, "Artifact not found.");

    const objectKey = String(row.rows[0].object_key);

    // Delete R2 object first. If this throws, we abort and leave the DB intact.
    await deletePrivateObject(workspaceId, objectKey);

    const client = await db.connect();
    try {
        await client.query("BEGIN");

        // Order matters: share_artifacts has a plain FK to shares (no
        // ON DELETE CASCADE). A single share may reference MULTIPLE
        // artifacts, so we cannot just delete the join rows for THIS
        // artifact — we must clear ALL of each affected share's join
        // rows before deleting the share itself. Otherwise Postgres
        // rejects with 23503 foreign_key_violation.

        // 1. Capture the share IDs that reference this artifact.
        const affectedShares = await client.query(
            `SELECT share_id FROM share_artifacts
             WHERE workspace_id = $1 AND artifact_id = $2`,
            [workspaceId, artifactId]
        );

        const shareIds = affectedShares.rows.map((r: { share_id: string }) => r.share_id);

        // 2. Delete ALL share_artifacts rows for those shares (not just
        //    for this artifact), then delete the shares themselves.
        let sharesDeletedCount = 0;
        if (shareIds.length > 0) {
            await client.query(
                `DELETE FROM share_artifacts
                 WHERE workspace_id = $1 AND share_id = ANY($2::uuid[])`,
                [workspaceId, shareIds]
            );

            const sharesDeleted = await client.query(
                `DELETE FROM shares
                 WHERE workspace_id = $1 AND id = ANY($2::uuid[])
                 RETURNING id`,
                [workspaceId, shareIds]
            );
            sharesDeletedCount = sharesDeleted.rowCount ?? 0;
        }

        // Delete the artifact. FK cascade removes artifact_pairs rows.
        await client.query(
            `DELETE FROM artifacts
             WHERE workspace_id = $1 AND id = $2`,
            [workspaceId, artifactId]
        );

        await client.query(
            `INSERT INTO audit_events(workspace_id, actor_id, action, outcome, metadata)
             VALUES($1,$2,'artifact.delete','success',$3::jsonb)`,
            [workspaceId, userId, JSON.stringify({
                artifactId,
                deletedShares: sharesDeletedCount ?? 0,
            })]
        );

        await client.query("COMMIT");
        return { deletedShares: sharesDeletedCount ?? 0 };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}