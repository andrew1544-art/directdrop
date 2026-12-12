import { z } from "zod";
import { db } from "./db";
import { ShareError } from "./shares";
import { importTemplate } from "./template-import";

export const templateManagementSchema =
    z.discriminatedUnion("action",[
        z.object({
            action:z.literal("rename"),
            templateId:z.string().uuid(),
            name:z.string().trim().min(1).max(100),
        }).strict(),

        z.object({
            action:z.literal("replace"),
            templateId:z.string().uuid(),
            name:z.string().trim().min(1).max(100),
            filename:z.string().min(1).max(180),
            html:z.string().min(1).max(262144),
        }).strict(),

        z.object({
            action:z.literal("delete"),
            templateId:z.string().uuid(),
        }).strict(),
    ]);

export async function manageTemplate(
    userId:string,
    workspaceId:string,
    rawInput:unknown
) {
    const uuid = z.string().uuid();

    if (
        !uuid.safeParse(userId).success ||
        !uuid.safeParse(workspaceId).success
    ) {
        throw new ShareError(
            400,"Invalid workspace reference."
        );
    }

    const parsed =
        templateManagementSchema.safeParse(rawInput);

    if (!parsed.success) {
        throw new ShareError(
            400,"Invalid template management request."
        );
    }

    const input = parsed.data;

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
               AND m.role IN ('owner','admin')
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount !== 1) {
            throw new ShareError(
                403,"Access denied."
            );
        }

        if (
            input.action==="delete" &&
            access.rows[0].role!=="owner"
        ) {
            throw new ShareError(
                403,"Only workspace owners may delete templates."
            );
        }

        const existing = await client.query(
            `SELECT id
             FROM custom_templates
             WHERE workspace_id=$1
               AND id=$2
               AND status='draft'
             FOR UPDATE`,
            [workspaceId,input.templateId]
        );

        if (existing.rowCount !== 1) {
            throw new ShareError(
                404,"Template not found."
            );
        }

        let result;

        if (input.action==="rename") {
            result = await client.query(
                `UPDATE custom_templates
                 SET name=$3
                 WHERE workspace_id=$1 AND id=$2
                 RETURNING
                    id,name,filename,sha256,
                    size_bytes,sanitized,status,created_at`,
                [
                    workspaceId,
                    input.templateId,
                    input.name,
                ]
            );

        } else if (input.action==="replace") {
            let replacement:ReturnType<typeof importTemplate>;

            try {
                replacement = importTemplate({
                    name:input.name,
                    filename:input.filename,
                    html:input.html,
                });
            } catch {
                throw new ShareError(
                    400,"Invalid replacement HTML."
                );
            }

            if (replacement.sizeBytes > 262144) {
                throw new ShareError(
                    400,"Sanitized template exceeds size limit."
                );
            }

            result = await client.query(
                `UPDATE custom_templates
                 SET name=$3,
                     filename=$4,
                     sanitized_html=$5,
                     sha256=$6,
                     size_bytes=$7,
                     sanitized=$8
                 WHERE workspace_id=$1 AND id=$2
                 RETURNING
                    id,name,filename,sha256,
                    size_bytes,sanitized,status,created_at`,
                [
                    workspaceId,
                    input.templateId,
                    replacement.name,
                    replacement.filename,
                    replacement.html,
                    replacement.sha256,
                    replacement.sizeBytes,
                    replacement.sanitized,
                ]
            );

        } else {
            result = await client.query(
                `DELETE FROM custom_templates
                 WHERE workspace_id=$1 AND id=$2
                 RETURNING id,name`,
                [workspaceId,input.templateId]
            );
        }

        if (result.rowCount !== 1) {
            throw new ShareError(
                409,"Template mutation failed."
            );
        }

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
                "template."+input.action,
                JSON.stringify({
                    templateId:input.templateId,
                }),
            ]
        );

        await client.query("COMMIT");

        return {
            action:input.action,
            template:result.rows[0],
        };

    } catch(error) {
        await client.query("ROLLBACK");

        if (
            typeof error==="object" &&
            error!==null &&
            "code" in error &&
            error.code==="23503"
        ) {
            throw new ShareError(
                409,"This template is assigned to a design. Remove the assignment before deletion."
            );
        }

        throw error;
    } finally {
        client.release();
    }
}