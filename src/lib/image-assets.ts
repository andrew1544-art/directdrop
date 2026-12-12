import { z } from "zod";
import { createHash } from "node:crypto";
import { db } from "./db";
import { ShareError } from "./shares";
import { normalizeImage } from "./image-validation";

export const MAX_WORKSPACE_IMAGE_BYTES =
    20*1024*1024;

export const MAX_WORKSPACE_IMAGES = 50;

const uuid = z.string().uuid();

function validateReferences(...values:string[]) {
    if (values.some(
        value=>!uuid.safeParse(value).success
    )) {
        throw new ShareError(
            400,"Invalid image asset reference."
        );
    }
}

export async function listImageAssets(
    userId:string,
    workspaceId:string
) {
    validateReferences(userId,workspaceId);

    const result = await db.query(
        `SELECT
            a.id,a.filename,a.content_type,
            a.width,a.height,a.size_bytes,
            a.sha256,a.created_at
         FROM image_assets a
         JOIN workspace_members m
           ON m.workspace_id=a.workspace_id
         JOIN users u ON u.id=m.user_id
         WHERE a.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
         ORDER BY a.created_at DESC
         LIMIT 50`,
        [workspaceId,userId]
    );

    return result.rows;
}

export async function createImageAsset(
    userId:string,
    workspaceId:string,
    filename:string,
    input:Uint8Array
) {
    validateReferences(userId,workspaceId);

    const preflight = await db.query(
        `SELECT m.role
         FROM workspace_members m
         JOIN users u ON u.id=m.user_id
         WHERE m.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
           AND m.role IN ('owner','admin')`,
        [workspaceId,userId]
    );

    if (preflight.rowCount!==1) {
        throw new ShareError(
            403,"Access denied."
        );
    }

    let image:Awaited<
        ReturnType<typeof normalizeImage>
    >;

    try {
        image = await normalizeImage(
            filename,input
        );
    } catch {
        throw new ShareError(
            400,"Invalid or unsupported image."
        );
    }

    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const workspace = await client.query(
            `SELECT id FROM workspaces
             WHERE id=$1
             FOR UPDATE`,
            [workspaceId]
        );

        if (workspace.rowCount!==1) {
            throw new ShareError(
                404,"Workspace not found."
            );
        }

        const access = await client.query(
            `SELECT m.role
             FROM workspace_members m
             JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1
               AND m.user_id=$2
               AND u.disabled=FALSE
               AND m.role IN ('owner','admin')
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount!==1) {
            throw new ShareError(
                403,"Access denied."
            );
        }

        const usage = await client.query(
            `SELECT
                COUNT(*)::integer AS count,
                COALESCE(SUM(size_bytes),0)::bigint AS bytes
             FROM image_assets
             WHERE workspace_id=$1`,
            [workspaceId]
        );

        const count = Number(usage.rows[0].count);
        const bytes = Number(usage.rows[0].bytes);

        if (
            count>=MAX_WORKSPACE_IMAGES ||
            bytes+image.sizeBytes>
                MAX_WORKSPACE_IMAGE_BYTES
        ) {
            throw new ShareError(
                409,"Workspace image quota exceeded."
            );
        }

        const inserted = await client.query(
            `INSERT INTO image_assets(
                workspace_id,created_by,filename,
                content_type,image_data,width,height,
                size_bytes,sha256
             )
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
             RETURNING
                id,filename,content_type,width,height,
                size_bytes,sha256,created_at`,
            [
                workspaceId,
                userId,
                image.filename,
                image.contentType,
                image.data,
                image.width,
                image.height,
                image.sizeBytes,
                image.sha256,
            ]
        );

        const asset = inserted.rows[0];

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,actor_id,action,
                outcome,metadata
             )
             VALUES($1,$2,'image.create','success',$3)`,
            [
                workspaceId,
                userId,
                JSON.stringify({
                    imageId:asset.id,
                    sha256:asset.sha256,
                }),
            ]
        );

        await client.query("COMMIT");

        return asset;

    } catch(error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export async function readImageAsset(
    userId:string,
    workspaceId:string,
    imageId:string
) {
    validateReferences(
        userId,workspaceId,imageId
    );

    const result = await db.query(
        `SELECT
            a.id,a.filename,a.content_type,
            a.image_data,a.size_bytes,a.sha256
         FROM image_assets a
         JOIN workspace_members m
           ON m.workspace_id=a.workspace_id
         JOIN users u ON u.id=m.user_id
         WHERE a.workspace_id=$1
           AND a.id=$2
           AND m.user_id=$3
           AND u.disabled=FALSE`,
        [workspaceId,imageId,userId]
    );

    if (result.rowCount!==1) {
        throw new ShareError(
            404,"Image not found."
        );
    }

    const asset = result.rows[0];

    const actualHash = createHash("sha256")
        .update(asset.image_data)
        .digest("hex");

    if (
        actualHash!==asset.sha256 ||
        asset.image_data.byteLength!==asset.size_bytes
    ) {
        throw new ShareError(
            409,"Image integrity check failed."
        );
    }

    return {
        id:asset.id,
        filename:asset.filename,
        contentType:"image/webp",
        data:asset.image_data as Buffer,
        sha256:asset.sha256,
    };
}