import { z } from "zod";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { importTemplate } from "@/lib/template-import";

import {
    authorizeShareRequest,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

export async function GET(request:Request) {
    try {
        const access = await authorizeShareRequest(
            request,false
        );

        const templateId = z.string().uuid().safeParse(
            new URL(request.url).searchParams.get("templateId")
        );

        if (!templateId.success) {
            return shareReply(400,{
                error:"Invalid template reference."
            });
        }

        const result = await db.query(
            `SELECT
                t.name,
                t.filename,
                t.sanitized_html,
                t.sha256,
                t.size_bytes
             FROM custom_templates t
             JOIN workspace_members m
               ON m.workspace_id=t.workspace_id
             JOIN users u ON u.id=m.user_id
             WHERE t.workspace_id=$1
               AND t.id=$2
               AND m.user_id=$3
               AND u.disabled=FALSE
               AND t.status='draft'`,
            [
                access.workspaceId,
                templateId.data,
                access.userId
            ]
        );

        if (result.rowCount !== 1) {
            return shareReply(404,{
                error:"Template not found."
            });
        }

        const row = result.rows[0];

        const hash = createHash("sha256")
            .update(row.sanitized_html,"utf8")
            .digest("hex");

        if (
            hash !== row.sha256 ||
            Buffer.byteLength(
                row.sanitized_html,"utf8"
            ) !== row.size_bytes
        ) {
            return shareReply(409,{
                error:"Template integrity check failed."
            });
        }

        const verified = importTemplate({
            name:row.name,
            filename:row.filename,
            html:row.sanitized_html,
        });

        return shareReply(200,{
            template:{
                name:row.name,
                html:verified.html,
                status:"draft",
            }
        });

    } catch(error) {
        return shareFailure(error);
    }
}