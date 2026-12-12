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