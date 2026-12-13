import { z } from "zod";
import { db } from "./db";
import { ShareError } from "./shares";

const uuid = z.string().uuid();

export const designInputSchema = z.discriminatedUnion(
    "designType",[
        z.object({
            name:z.string().trim().min(1).max(100),
            designType:z.literal("theme"),
            themeId:uuid,
            logoImageId:uuid.nullable().default(null),
        }).strict(),

        z.object({
            name:z.string().trim().min(1).max(100),
            designType:z.literal("custom"),
            templateId:uuid,
            logoImageId:uuid.nullable().default(null),
        }).strict(),
    ]
);

export const designManagementSchema =
    z.discriminatedUnion("action",[
        z.object({
            action:z.literal("update"),
            designId:uuid,
            design:designInputSchema,
        }).strict(),

        z.object({
            action:z.literal("delete"),
            designId:uuid,
        }).strict(),
    ]);

function validateReferences(...values:string[]) {
    if (values.some(value=>!uuid.safeParse(value).success)) {
        throw new ShareError(
            400,"Invalid design reference."
        );
    }
}

function isReferenceConflict(error:unknown) {
    return typeof error==="object" &&
        error!==null &&
        "code" in error &&
        error.code==="23503";
}

export async function listLandingDesigns(
    userId:string,
    workspaceId:string
) {
    validateReferences(userId,workspaceId);

    const result = await db.query(
        `SELECT
            d.id,d.name,d.design_type,
            d.theme_id,d.template_id,d.logo_image_id,
            d.status,d.created_at,d.updated_at,
            t.name AS theme_name,
            c.name AS template_name,
            i.filename AS logo_filename
         FROM landing_designs d
         JOIN workspace_members m
           ON m.workspace_id=d.workspace_id
         JOIN users u
           ON u.id=m.user_id
         LEFT JOIN themes t
           ON t.workspace_id=d.workspace_id
          AND t.id=d.theme_id
         LEFT JOIN custom_templates c
           ON c.workspace_id=d.workspace_id
          AND c.id=d.template_id
         LEFT JOIN image_assets i
           ON i.workspace_id=d.workspace_id
          AND i.id=d.logo_image_id
         WHERE d.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
         ORDER BY d.created_at DESC
         LIMIT 100`,
        [workspaceId,userId]
    );

    return result.rows;
}

export async function saveLandingDesign(
    userId:string,
    workspaceId:string,
    rawInput:unknown,
    designId?:string
) {
    validateReferences(userId,workspaceId);

    if (designId) validateReferences(designId);

    const parsed = designInputSchema.safeParse(rawInput);

    if (!parsed.success) {
        throw new ShareError(
            400,"Invalid design configuration."
        );
    }

    const input = parsed.data;

    const themeId = input.designType==="theme"
        ? input.themeId
        : null;

    const templateId = input.designType==="custom"
        ? input.templateId
        : null;

    // On CREATE (no designId), auto-attach the most recent workspace logo
    // when the caller didn't specify one. This makes "upload once" the
    // default: new designs inherit the workspace's latest logo, and users
    // can still override per-design in DesignPanel.
    let effectiveLogoImageId = input.logoImageId;
    if (!designId && !effectiveLogoImageId) {
        const recent = await db.query(
            `SELECT id FROM image_assets
             WHERE workspace_id=$1
             ORDER BY created_at DESC
             LIMIT 1`,
            [workspaceId]
        );
        if (recent.rows[0]) {
            effectiveLogoImageId = recent.rows[0].id;
        }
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
               AND m.role IN ('owner','admin')
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount!==1) {
            throw new ShareError(
                403,"Design editing is not permitted."
            );
        }

        if (themeId) {
            const theme = await client.query(
                `SELECT id FROM themes
                 WHERE workspace_id=$1 AND id=$2
                 FOR KEY SHARE`,
                [workspaceId,themeId]
            );

            if (theme.rowCount!==1) {
                throw new ShareError(
                    404,"Theme not found."
                );
            }
        }

        if (templateId) {
            const template = await client.query(
                `SELECT id FROM custom_templates
                 WHERE workspace_id=$1 AND id=$2
                   AND status='draft'
                 FOR KEY SHARE`,
                [workspaceId,templateId]
            );

            if (template.rowCount!==1) {
                throw new ShareError(
                    404,"Template not found."
                );
            }
        }

        if (effectiveLogoImageId) {
            const logo = await client.query(
                `SELECT id FROM image_assets
                 WHERE workspace_id=$1 AND id=$2
                 FOR KEY SHARE`,
                [workspaceId,effectiveLogoImageId]
            );

            if (logo.rowCount!==1) {
                throw new ShareError(
                    404,"Logo not found."
                );
            }
        }

        const result = designId
            ? await client.query(
                `UPDATE landing_designs
                 SET name=$3,
                     design_type=$4,
                     theme_id=$5,
                     template_id=$6,
                     logo_image_id=$7,
                     updated_at=NOW()
                 WHERE workspace_id=$1
                   AND id=$2
                   AND status='draft'
                 RETURNING *`,
                [
                    workspaceId,designId,input.name,
                    input.designType,themeId,templateId,
                    effectiveLogoImageId,
                ]
            )
            : await client.query(
                `INSERT INTO landing_designs(
                    workspace_id,created_by,name,
                    design_type,theme_id,template_id,
                    logo_image_id
                 )
                 VALUES($1,$2,$3,$4,$5,$6,$7)
                 RETURNING *`,
                [
                    workspaceId,userId,input.name,
                    input.designType,themeId,templateId,
                    effectiveLogoImageId,
                ]
            );

        if (result.rowCount!==1) {
            throw new ShareError(
                404,"Design not found."
            );
        }

        const design = result.rows[0];

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,actor_id,
                action,outcome,metadata
             )
             VALUES($1,$2,$3,'success',$4)`,
            [
                workspaceId,userId,
                designId ? "design.update" : "design.create",
                JSON.stringify({
                    designId:design.id,
                    designType:design.design_type,
                    logoImageId:design.logo_image_id,
                }),
            ]
        );

        await client.query("COMMIT");

        return design;

    } catch(error) {
        await client.query("ROLLBACK");

        if (isReferenceConflict(error)) {
            throw new ShareError(
                409,"A design reference is no longer available."
            );
        }

        throw error;
    } finally {
        client.release();
    }
}

export async function deleteLandingDesign(
    userId:string,
    workspaceId:string,
    designId:string
) {
    validateReferences(
        userId,workspaceId,designId
    );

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
                403,"Only owners can delete designs."
            );
        }

        const result = await client.query(
            `DELETE FROM landing_designs
             WHERE workspace_id=$1
               AND id=$2
               AND status='draft'
             RETURNING id,name`,
            [workspaceId,designId]
        );

        if (result.rowCount!==1) {
            throw new ShareError(
                404,"Design not found."
            );
        }

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,actor_id,
                action,outcome,metadata
             )
             VALUES(
                $1,$2,'design.delete','success',$3
             )`,
            [
                workspaceId,userId,
                JSON.stringify({designId}),
            ]
        );

        await client.query("COMMIT");

        return result.rows[0];

    } catch(error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export interface CreateLandingDesignInput {
  workspaceId: string;
  userId: string;
  designType: "theme" | "custom";
  name: string;
  themeId?: string;
  templateId?: string;
  logoImageId?: string;
}

/**
 * Inserts a landing_designs row. Enforces the check constraint server-side:
 *   design_type='theme'  => theme_id NOT NULL, template_id NULL
 *   design_type='custom' => template_id NOT NULL, theme_id NULL
 * Caller must pass name (1..100 chars), per landing_designs_name_check.
 */
export async function createLandingDesign(input: CreateLandingDesignInput): Promise<{ id: string }> {
  const uuid = z.string().uuid();
  if (!uuid.safeParse(input.workspaceId).success || !uuid.safeParse(input.userId).success) {
    throw new Error("Invalid workspace/user reference.");
  }
  if (!input.name || input.name.length < 1 || input.name.length > 100) {
    throw new Error("Design name must be 1..100 characters.");
  }

  if (input.designType === "theme") {
    if (!input.themeId || input.templateId) {
      throw new Error("theme design requires themeId, forbids templateId");
    }
  } else if (input.designType === "custom") {
    if (!input.templateId || input.themeId) {
      throw new Error("custom design requires templateId, forbids themeId");
    }
  } else {
    throw new Error("Invalid design_type.");
  }

  // Auto-attach the most recent workspace logo when caller didn't specify one
  let effectiveLogoImageId = input.logoImageId ?? null;
  if (!effectiveLogoImageId) {
    const recent = await db.query(
      `SELECT id FROM image_assets
       WHERE workspace_id=$1
       ORDER BY created_at DESC
       LIMIT 1`,
      [input.workspaceId]
    );
    if (recent.rows[0]) {
      effectiveLogoImageId = recent.rows[0].id;
    }
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // Membership check
    const m = await client.query(
      `SELECT m.role FROM workspace_members m
         JOIN users u ON u.id=m.user_id
        WHERE m.workspace_id=$1 AND m.user_id=$2
          AND m.role IN ('owner','admin') AND u.disabled=FALSE`,
      [input.workspaceId, input.userId]
    );
    if (m.rowCount !== 1) throw new Error("Access denied.");

    // Confirm referenced template/theme belongs to this workspace.
    if (input.designType === "custom") {
      const t = await client.query(
        `SELECT 1 FROM custom_templates WHERE workspace_id=$1 AND id=$2`,
        [input.workspaceId, input.templateId]
      );
      if (t.rowCount !== 1) throw new Error("Template not found in workspace.");
    } else if (input.themeId) {
      const th = await client.query(
        `SELECT 1 FROM themes WHERE workspace_id=$1 AND id=$2`,
        [input.workspaceId, input.themeId]
      );
      if (th.rowCount !== 1) throw new Error("Theme not found in workspace.");
    }

    const r = await client.query(
      `INSERT INTO landing_designs(
          workspace_id, created_by, name, design_type,
          theme_id, template_id, logo_image_id, status
       ) VALUES($1,$2,$3,$4,$5,$6,$7,'draft')
       RETURNING id`,
      [
        input.workspaceId,
        input.userId,
        input.name,
        input.designType,
        input.themeId ?? null,
        input.templateId ?? null,
        effectiveLogoImageId,
      ]
    );

    await client.query(
      `INSERT INTO audit_events(workspace_id, actor_id, action, outcome, metadata)
       VALUES($1,$2,'landing_design.create','success',$3::jsonb)`,
      [input.workspaceId, input.userId, JSON.stringify({ designId: r.rows[0].id, designType: input.designType })]
    );

    await client.query("COMMIT");
    return { id: String(r.rows[0].id) };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}