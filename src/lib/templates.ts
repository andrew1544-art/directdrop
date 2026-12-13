import { db } from "./db";
import { z } from "zod";
import { ShareError } from "./shares";
import { importTemplate } from "./template-import";
import { BUILTIN_TEMPLATES, getBuiltinTemplate } from "./builtin-templates";

export interface UnifiedTemplate {
  id: string;
  name: string;
  source: "builtin" | "custom";
  description?: string;
  filename?: string;
  sha256?: string;
  size_bytes?: number;
  sanitized?: boolean;
  status?: string;
  created_at?: string;
}

/**
 * Returns built-ins first (virtual, non-persisted), then custom templates
 * scoped to the workspace. Callers render built-ins with a "Use as starting
 * point" action that POSTs to /api/templates/clone.
 */
export async function listTemplates(
  userId: string,
  workspaceId: string,
): Promise<UnifiedTemplate[]> {
  const builtins: UnifiedTemplate[] = BUILTIN_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    source: "builtin" as const,
    description: t.description,
  }));

  const result = await db.query(
    `SELECT
        t.id,
        t.name,
        t.filename,
        t.sha256,
        t.size_bytes,
        t.sanitized,
        t.status,
        t.created_at
     FROM custom_templates t
     JOIN workspace_members m
        ON m.workspace_id=t.workspace_id
     JOIN users u ON u.id=m.user_id
     WHERE t.workspace_id=$1
       AND m.user_id=$2
       AND u.disabled=FALSE
     ORDER BY t.created_at DESC
     LIMIT 100`,
    [workspaceId, userId],
  );

  const customs: UnifiedTemplate[] = result.rows.map((r: any) => ({
    id: String(r.id),
    name: String(r.name),
    source: "custom" as const,
    filename: r.filename == null ? undefined : String(r.filename),
    sha256: r.sha256 == null ? undefined : String(r.sha256),
    size_bytes: r.size_bytes == null ? undefined : Number(r.size_bytes),
    sanitized: r.sanitized == null ? undefined : Boolean(r.sanitized),
    status: r.status == null ? undefined : String(r.status),
    created_at: r.created_at == null ? undefined : String(r.created_at),
  }));

  return [...builtins, ...customs];
}

/**
 * Clones a virtual built-in template into a real custom_templates row.
 * Runs the same sanitizer as the import path so DB invariants
 * (size_bytes = octet_length(sanitized_html), sha256 format) hold.
 */
export async function cloneBuiltinTemplate(
  userId: string,
  workspaceId: string,
  builtinId: string,
): Promise<string> {
  const uuid = z.string().uuid();
  if (!uuid.safeParse(userId).success || !uuid.safeParse(workspaceId).success) {
    throw new ShareError(400, "Invalid workspace reference.");
  }

  const builtin = getBuiltinTemplate(builtinId);
  if (!builtin) {
    throw new ShareError(404, "Unknown built-in template.");
  }

  let template: ReturnType<typeof importTemplate>;
  try {
    template = importTemplate({
      name: `${builtin.name} (copy)`,
      filename: `${builtin.name.toLowerCase()}.html`,
      html: builtin.html,
    });
  } catch {
    throw new ShareError(400, "Built-in template failed sanitization.");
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
      [workspaceId, userId],
    );
    if (access.rowCount !== 1) {
      throw new ShareError(403, "Access denied.");
    }

    const result = await client.query(
      `INSERT INTO custom_templates(
          workspace_id, created_by, name, filename, sanitized_html,
          sha256, size_bytes, sanitized
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id`,
      [
        workspaceId,
        userId,
        template.name,
        template.filename,
        template.html,
        template.sha256,
        template.sizeBytes,
        template.sanitized,
      ],
    );

    const savedId = String(result.rows[0].id);

    await client.query(
      `INSERT INTO audit_events(
          workspace_id, actor_id, action, outcome, metadata
       ) VALUES($1,$2,'template.clone','success',$3::jsonb)`,
      [workspaceId, userId, JSON.stringify({ templateId: savedId, builtinId })],
    );

    await client.query("COMMIT");
    return savedId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function createTemplate(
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

    let template:ReturnType<typeof importTemplate>;

    try {
        template = importTemplate(rawInput);
    } catch {
        throw new ShareError(
            400,"Invalid or unsupported HTML template."
        );
    }

    if (template.sizeBytes > 262144) {
        throw new ShareError(
            400,"Sanitized template exceeds size limit."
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
               AND m.role IN ('owner','admin')
               AND u.disabled=FALSE
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount !== 1) {
            throw new ShareError(
                403,"Access denied."
            );
        }

        const result = await client.query(
            `INSERT INTO custom_templates(
                workspace_id,
                created_by,
                name,
                filename,
                sanitized_html,
                sha256,
                size_bytes,
                sanitized
             )
             VALUES($1,$2,$3,$4,$5,$6,$7,$8)
             RETURNING
                id,name,filename,sha256,
                size_bytes,sanitized,status,created_at`,
            [
                workspaceId,
                userId,
                template.name,
                template.filename,
                template.html,
                template.sha256,
                template.sizeBytes,
                template.sanitized,
            ]
        );

        const saved = result.rows[0];

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,
                actor_id,
                action,
                outcome,
                metadata
             )
             VALUES($1,$2,'template.import','success',$3)`,
            [
                workspaceId,
                userId,
                JSON.stringify({
                    templateId:saved.id,
                    sha256:saved.sha256,
                }),
            ]
        );

        await client.query("COMMIT");

        return saved;

    } catch(error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}