import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { ShareError } from "./shares";
import { importTemplate } from "./template-import";
import { rebuildToHtml, rebuildToMjml, DOWNLOAD_UI_MARKER } from "./template-rebuild";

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

        z.object({
            action:z.literal("rebuild-replace"),
            templateId:z.string().uuid(),
            sourceHtml:z.string().min(1).max(262144),
            outputFormat:z.enum(["html","mjml"]),
            name:z.string().trim().min(1).max(100).optional(),
        }).strict(),

        z.object({
            action:z.literal("rebuild-new"),
            name:z.string().trim().min(1).max(100),
            sourceHtml:z.string().min(1).max(262144),
            outputFormat:z.enum(["html","mjml"]),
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

        const needsExistingRow =
            input.action === "rename" ||
            input.action === "replace" ||
            input.action === "delete" ||
            input.action === "rebuild-replace";

        if (needsExistingRow) {
            const existing = await client.query(
                `SELECT id, sanitized_html
                 FROM custom_templates
                 WHERE workspace_id=$1
                   AND id=$2
                   AND status='draft'
                 FOR UPDATE`,
                [workspaceId, "templateId" in input ? input.templateId : null]
            );
            if (existing.rowCount !== 1) {
                throw new ShareError(404, "Template not found.");
            }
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

        } else if (input.action==="rebuild-replace") {
            // Load existing row so we can preserve its marker if the new source lacks one.
            const existingRow = await client.query(
                `SELECT sanitized_html FROM custom_templates
                  WHERE workspace_id=$1 AND id=$2`,
                [workspaceId, input.templateId]
            );
            const existingHtml = String(existingRow.rows[0]?.sanitized_html ?? "");
            const existingHadMarker = existingHtml.includes(DOWNLOAD_UI_MARKER);

            // If source lacks marker but existing has one, seed marker into source
            // so rebuild produces a marker-bearing output (share wiring stays intact).
            const hadMarkerInSource = input.sourceHtml.includes(DOWNLOAD_UI_MARKER);
            const shouldKeepMarker = hadMarkerInSource || existingHadMarker;
            const srcWithMarker = shouldKeepMarker && !hadMarkerInSource
                ? input.sourceHtml + DOWNLOAD_UI_MARKER
                : input.sourceHtml;

            let rebuilt;
            try {
                rebuilt = input.outputFormat === "mjml"
                    ? await rebuildToMjml(srcWithMarker)
                    : rebuildToHtml(srcWithMarker);
            } catch (err) {
                throw new ShareError(400, "Could not rebuild template - invalid HTML or unsupported content.");
            }

            // Marker-preserve for HTML path (rebuildToHtml strips comments)
            let sanitizedHtml = rebuilt.sanitizedHtml;
            if (shouldKeepMarker && !sanitizedHtml.includes(DOWNLOAD_UI_MARKER)) {
                const idx = sanitizedHtml.toLowerCase().lastIndexOf("</body>");
                sanitizedHtml = idx !== -1
                    ? sanitizedHtml.slice(0, idx) + DOWNLOAD_UI_MARKER + sanitizedHtml.slice(idx)
                    : sanitizedHtml + DOWNLOAD_UI_MARKER;
            }

            const sizeBytes = Buffer.byteLength(sanitizedHtml, "utf8");
            if (sizeBytes < 1 || sizeBytes > 262144) {
                throw new ShareError(400, "Rebuilt template exceeds size limit.");
            }
            const sha256 = createHash("sha256").update(sanitizedHtml, "utf8").digest("hex");

            // Derive filename from existing or from provided name.
            const filenameRow = await client.query(
                `SELECT filename FROM custom_templates WHERE workspace_id=$1 AND id=$2`,
                [workspaceId, input.templateId]
            );
            const baseFilename = input.name
                ? (input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "template") + ".html"
                : String(filenameRow.rows[0]?.filename ?? "template.html");

            try {
                result = await client.query(
                    `UPDATE custom_templates
                        SET name=COALESCE($3, name),
                            filename=$4,
                            sanitized_html=$5,
                            sha256=$6,
                            size_bytes=$7,
                            sanitized=TRUE,
                            mjml_source=$8
                      WHERE workspace_id=$1 AND id=$2
                      RETURNING
                         id,name,filename,sha256,
                         size_bytes,sanitized,status,created_at`,
                    [
                        workspaceId,
                        input.templateId,
                        input.name ?? null,
                        baseFilename,
                        sanitizedHtml,
                        sha256,
                        sizeBytes,
                        rebuilt.mjmlSource ?? null,
                    ]
                );
            } catch (err) {
                if (
                    err &&
                    typeof err === "object" &&
                    "code" in err &&
                    (err as { code: unknown }).code === "23505"
                ) {
                    throw new ShareError(
                        409,
                        "A template with this name already exists. Choose a different name."
                    );
                }
                throw err;
            }

        } else if (input.action==="rebuild-new") {
            const hadMarkerInSource = input.sourceHtml.includes(DOWNLOAD_UI_MARKER);

            let rebuilt;
            try {
                rebuilt = input.outputFormat === "mjml"
                    ? await rebuildToMjml(input.sourceHtml)
                    : rebuildToHtml(input.sourceHtml);
            } catch (err) {
                throw new ShareError(400, "Could not rebuild template - invalid HTML or unsupported content.");
            }

            let sanitizedHtml = rebuilt.sanitizedHtml;
            if (hadMarkerInSource && !sanitizedHtml.includes(DOWNLOAD_UI_MARKER)) {
                const idx = sanitizedHtml.toLowerCase().lastIndexOf("</body>");
                sanitizedHtml = idx !== -1
                    ? sanitizedHtml.slice(0, idx) + DOWNLOAD_UI_MARKER + sanitizedHtml.slice(idx)
                    : sanitizedHtml + DOWNLOAD_UI_MARKER;
            }

            const sizeBytes = Buffer.byteLength(sanitizedHtml, "utf8");
            if (sizeBytes < 1 || sizeBytes > 262144) {
                throw new ShareError(400, "Rebuilt template exceeds size limit.");
            }
            const sha256 = createHash("sha256").update(sanitizedHtml, "utf8").digest("hex");
            const filename = (input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "template") + ".html";

            try {
                result = await client.query(
                    `INSERT INTO custom_templates(
                        workspace_id,created_by,name,filename,
                        sanitized_html,sha256,size_bytes,sanitized,
                        mjml_source,status
                     ) VALUES($1,$2,$3,$4,$5,$6,$7,TRUE,$8,'draft')
                     RETURNING
                        id,name,filename,sha256,
                        size_bytes,sanitized,status,created_at`,
                    [
                        workspaceId,
                        userId,
                        input.name,
                        filename,
                        sanitizedHtml,
                        sha256,
                        sizeBytes,
                        rebuilt.mjmlSource ?? null,
                    ]
                );
            } catch (err) {
                if (
                    err &&
                    typeof err === "object" &&
                    "code" in err &&
                    (err as { code: unknown }).code === "23505"
                ) {
                    throw new ShareError(
                        409,
                        "A template with this name already exists. Choose a different name."
                    );
                }
                throw err;
            }

        } else {
            // Delete cascade: landing_designs.template_id has ON DELETE RESTRICT,
            // so any design referencing this template must be removed first or
            // the template DELETE fails with 23503.
            //
            // shares.workspace_landing_design_fkey is a COMPOSITE FK
            // (workspace_id, landing_design_id) with ON DELETE SET NULL. Postgres
            // sets ALL FK columns to NULL, including workspace_id -- but
            // shares.workspace_id is NOT NULL. So the design DELETE fails with
            // 23502 (not-null violation) before the SET NULL can complete.
            //
            // Fix: unlink shares from their designs MANUALLY first (set only
            // landing_design_id = NULL, keep workspace_id intact), THEN delete
            // the designs, THEN delete the template. Shares survive with
            // landing_design_id NULL and render as the built-in shell.
            await client.query(
                `UPDATE shares
                 SET landing_design_id = NULL
                 WHERE workspace_id = $1
                   AND landing_design_id IN (
                     SELECT id FROM landing_designs
                     WHERE workspace_id = $1 AND template_id = $2
                   )`,
                [workspaceId, input.templateId]
            );

            const deletedDesigns = await client.query(
                `DELETE FROM landing_designs
                 WHERE workspace_id = $1 AND template_id = $2
                 RETURNING id`,
                [workspaceId, input.templateId]
            );
            const deletedDesignCount = deletedDesigns.rowCount ?? 0;

            result = await client.query(
                `DELETE FROM custom_templates
                 WHERE workspace_id=$1 AND id=$2
                 RETURNING id,name`,
                [workspaceId,input.templateId]
            );

            (result as unknown as { designsDeleted?: number }).designsDeleted =
                deletedDesignCount;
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
                    templateId: input.action === "rebuild-new" ? undefined : input.templateId,
                }),
            ]
        );

        await client.query("COMMIT");

        return {
            action:input.action,
            template:result.rows[0],
            designsDeleted:
                (result as unknown as { designsDeleted?: number }).designsDeleted,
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