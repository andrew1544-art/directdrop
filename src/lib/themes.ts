import { z } from "zod";
import { db } from "./db";
import { ShareError } from "./shares";

import {
    themeInputSchema,
    resolveTheme,
} from "./theme-validation";

export async function listThemes(
    userId: string,
    workspaceId: string
) {
    const result = await db.query(
        `SELECT
            t.id,
            t.name,
            t.config,
            t.created_at
         FROM themes t
         JOIN workspace_members m
            ON m.workspace_id=t.workspace_id
         JOIN users u ON u.id=m.user_id
         WHERE t.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
         ORDER BY t.created_at DESC
         LIMIT 100`,
        [workspaceId,userId]
    );

    return result.rows.map(row => ({
        ...row,
        config:resolveTheme(row.config),
    }));
}

export async function saveTheme(
    userId: string,
    workspaceId: string,
    rawInput: unknown,
    themeId?: string
) {
    const uuid = z.string().uuid();

    if (
        !uuid.safeParse(userId).success ||
        !uuid.safeParse(workspaceId).success ||
        (
            themeId !== undefined &&
            !uuid.safeParse(themeId).success
        )
    ) {
        throw new ShareError(400,"Invalid theme reference.");
    }

    const parsed = themeInputSchema.safeParse(rawInput);

    if (!parsed.success) {
        throw new ShareError(400,"Invalid theme configuration.");
    }

    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const access = await client.query(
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

        if (access.rowCount !== 1) {
            throw new ShareError(403,"Access denied.");
        }

        const config = JSON.stringify(parsed.data.config);

        const result = themeId
            ? await client.query(
                `UPDATE themes
                 SET name=$3,config=$4::jsonb
                 WHERE workspace_id=$1 AND id=$2
                 RETURNING id,name,config,created_at`,
                [
                    workspaceId,
                    themeId,
                    parsed.data.name,
                    config,
                ]
            )
            : await client.query(
                `INSERT INTO themes(
                    workspace_id,name,config
                 )
                 VALUES($1,$2,$3::jsonb)
                 RETURNING id,name,config,created_at`,
                [
                    workspaceId,
                    parsed.data.name,
                    config,
                ]
            );

        if (result.rowCount !== 1) {
            throw new ShareError(404,"Theme unavailable.");
        }

        const theme = result.rows[0];

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,
                actor_id,
                action,
                outcome,
                metadata
             )
             VALUES($1,$2,$3,'success',$4)`,
            [
                workspaceId,
                userId,
                themeId ? "theme.update" : "theme.create",
                JSON.stringify({themeId:theme.id}),
            ]
        );

        await client.query("COMMIT");

        return theme;

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}