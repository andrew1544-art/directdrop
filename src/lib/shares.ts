import { db } from "./db";
import { z } from "zod";

import {
    shareInputSchema,
    generatePublicId,
    hashSharePassword,
    shareState,
} from "./share-validation";

export class ShareError extends Error {
    constructor(
        public readonly status: number,
        message: string
    ) {
        super(message);
    }
}

export async function createShare(
    userId: string,
    workspaceId: string,
    rawInput: unknown
) {
    z.string().uuid().parse(userId);
    z.string().uuid().parse(workspaceId);

    const parsed = shareInputSchema.safeParse(rawInput);

    if (!parsed.success) {
        throw new ShareError(400, "Invalid share configuration.");
    }

    const input = parsed.data;

    // Block 3D: password-protected shares are not yet supported by the
    // public landing/download routes. The API boundary already refuses them
    // (see POST /api/shares); this guard makes the library safe regardless
    // of caller, so no unusable password row can ever be inserted.
    if (input.accessMode === "password") {
        throw new ShareError(400, "Password-protected shares are not yet supported.");
    }

    // Password shares are refused above (Block 3D), so no hash is ever created.
    // Kept as an explicit null so the INSERT below stays unchanged and the
    // column stays nullable for future unlock-flow work (Block 3E).
    const passwordHash: string | null = null;

    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const membership = await client.query(
            `SELECT m.role
             FROM workspace_members m
             JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1
               AND m.user_id=$2
               AND m.role IN ('owner','admin')
               AND u.disabled=FALSE
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (membership.rowCount !== 1) {
            throw new ShareError(403, "Access denied.");
        }

        // If pairId is supplied, verify it belongs to this workspace and points
        // at artifacts we can see. Reject with 404 if not.
        if (input.pairId) {
            const pairCheck = await client.query(
                `SELECT p.id, p.exe_artifact_id, p.dll_artifact_id
                   FROM artifact_pairs p
                  WHERE p.workspace_id = $1 AND p.id = $2
                  LIMIT 1`,
                [workspaceId, input.pairId]
            );
            if (pairCheck.rowCount !== 1) {
                throw new ShareError(404, "Pair not found in this workspace.");
            }
        }

        const artifacts = await client.query(
            `SELECT a.id
             FROM artifacts a
             JOIN workspaces w ON w.id = a.workspace_id
             WHERE a.workspace_id=$1
               AND a.id=ANY($2::uuid[])
               AND (
                    a.scan_status='clean'
                    OR (a.scan_status='skipped' AND $3::boolean = true)
               )
               AND a.distribution_status='approved'
               AND (
                    a.signature_status='verified'
                    OR (w.self_distribution_allowed
                        AND a.signature_status IN ('unsigned','pending'))
               )
             FOR SHARE OF a`,
            [workspaceId,input.artifactIds,process.env.HOSTED_SCANNING_DISABLED === "true"]
        );

        if (
            artifacts.rowCount !== input.artifactIds.length
        ) {
            throw new ShareError(
                409,
                "One or more artifacts are unavailable or not approved."
            );
        }

        const result = await client.query(
            `INSERT INTO shares(
                public_id,
                workspace_id,
                created_by,
                title,
                description,
                access_mode,
                password_hash,
                expires_at,
                theme_id,
                landing_design_id,
                landing_config,
                artifact_pair_id
             )
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             RETURNING
                id, public_id,
                title,
                description,
                access_mode,
                expires_at,
                revoked_at,
                deleted_at,
                created_at`,
            [
                generatePublicId(),
                workspaceId,
                userId,
                input.title,
                input.description,
                input.accessMode,
                passwordHash,
                input.expiresAt,
                input.themeId ?? null,
                input.landingDesignId ?? null,
                {
                    ...((input as any).landingConfig ?? {}),
                    ...(input.downloadMode ? { downloadMode: input.downloadMode } : {}),
                },
                input.pairId ?? null,
            ]
        );

        const share = result.rows[0];

        for (const artifactId of input.artifactIds) {
            await client.query(
                `INSERT INTO share_artifacts(
                    workspace_id,share_id,artifact_id
                 ) VALUES($1,$2,$3)`,
                [workspaceId,share.id,artifactId]
            );
        }

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,actor_id,action,outcome,metadata
             ) VALUES($1,$2,'share.create','success',$3::jsonb)`,
            [
                workspaceId,
                userId,
                JSON.stringify({ shareId: share.id }),
            ]
        );

        await client.query("COMMIT");

        return {
            ...share,
            artifactIds: input.artifactIds,
            state: shareState(share),
        };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export async function listShares(
    userId: string,
    workspaceId: string
) {
    const result = await db.query(
        `SELECT
            s.id,
            s.public_id,
            s.title,
            s.description,
            s.access_mode,
            s.expires_at,
            s.revoked_at,
            s.deleted_at,
            s.view_count,
            s.last_viewed_at,
            s.created_at,
            s.updated_at,
            s.artifact_pair_id,
            (SELECT p.name FROM artifact_pairs p WHERE p.id = s.artifact_pair_id) AS artifact_pair_name,
            (
                SELECT COUNT(*)::int
                FROM share_artifacts sa
                WHERE sa.share_id=s.id
                  AND sa.workspace_id=s.workspace_id
            ) AS artifact_count
         FROM shares s
         JOIN workspace_members m
           ON m.workspace_id=s.workspace_id
         JOIN users u ON u.id=m.user_id
         WHERE s.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
           AND s.deleted_at IS NULL
         ORDER BY s.created_at DESC
         LIMIT 100`,
        [workspaceId,userId]
    );

    return result.rows.map(share => ({
        ...share,
        state: shareState(share),
    }));
}

export async function changeShareState(
    userId: string,
    workspaceId: string,
    shareId: string,
    action: "revoke" | "delete"
) {
    z.string().uuid().parse(userId);
    z.string().uuid().parse(workspaceId);
    z.string().uuid().parse(shareId);

    if (action !== "revoke" && action !== "delete") {
        throw new ShareError(400, "Invalid action.");
    }

    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const membership = await client.query(
            `SELECT m.role
             FROM workspace_members m
             JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1
               AND m.user_id=$2
               AND m.role IN ('owner','admin')
               AND u.disabled=FALSE
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (membership.rowCount !== 1) {
            throw new ShareError(403, "Access denied.");
        }

        const result = await client.query(
            `UPDATE shares
             SET revoked_at=COALESCE(revoked_at,NOW()),
                 deleted_at=CASE
                    WHEN $3='delete'
                    THEN COALESCE(deleted_at,NOW())
                    ELSE deleted_at
                 END,
                 updated_at=NOW()
             WHERE workspace_id=$1
               AND id=$2
               AND deleted_at IS NULL
             RETURNING
                id, public_id,
                revoked_at,
                deleted_at,
                expires_at`,
            [workspaceId,shareId,action]
        );

        if (result.rowCount !== 1) {
            throw new ShareError(404, "Share unavailable.");
        }

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,actor_id,action,outcome,metadata
             ) VALUES($1,$2,$3,'success',$4::jsonb)`,
            [
                workspaceId,
                userId,
                "share." + action,
                JSON.stringify({ shareId }),
            ]
        );

        await client.query("COMMIT");

        return {
            ...result.rows[0],
            state: shareState(result.rows[0]),
        };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}