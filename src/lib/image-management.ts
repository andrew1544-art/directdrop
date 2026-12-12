import { z } from "zod";
import { db } from "./db";
import { ShareError } from "./shares";

export const imageManagementSchema = z.object({
    imageId:z.string().uuid(),
    action:z.literal("delete"),
}).strict();

export async function deleteImageAsset(
    userId:string,
    workspaceId:string,
    imageId:string
) {
    const uuid = z.string().uuid();

    if (
        !uuid.safeParse(userId).success ||
        !uuid.safeParse(workspaceId).success ||
        !uuid.safeParse(imageId).success
    ) {
        throw new ShareError(
            400,"Invalid image reference."
        );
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
               AND u.disabled=FALSE
               AND m.role='owner'
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount!==1) {
            throw new ShareError(
                403,"Only workspace owners can delete images."
            );
        }

        const deleted = await client.query(
            `DELETE FROM image_assets
             WHERE workspace_id=$1
               AND id=$2
             RETURNING id,filename,sha256,size_bytes`,
            [workspaceId,imageId]
        );

        if (deleted.rowCount!==1) {
            throw new ShareError(
                404,"Image not found."
            );
        }

        const image = deleted.rows[0];

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,actor_id,
                action,outcome,metadata
             )
             VALUES(
                $1,$2,'image.delete','success',$3
             )`,
            [
                workspaceId,
                userId,
                JSON.stringify({
                    imageId:image.id,
                    filename:image.filename,
                    sha256:image.sha256,
                    sizeBytes:image.size_bytes,
                }),
            ]
        );

        await client.query("COMMIT");

        return image;

    } catch(error) {
        await client.query("ROLLBACK");

        if (
            typeof error==="object" &&
            error!==null &&
            "code" in error &&
            error.code==="23503"
        ) {
            throw new ShareError(
                409,"This image is assigned to a design. Detach it before deletion."
            );
        }

        throw error;
    } finally {
        client.release();
    }
}