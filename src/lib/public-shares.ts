import { db } from "./db";
import { resolveTheme } from "./theme-validation";

export type PublicShare = {
  id: string;
  public_id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  access_mode: "public" | "password" | "email-gate";
  expires_at: string | null;
  revoked_at: string | null;
  deleted_at: string | null;
  landing_config: Record<string, unknown>;
  theme_id: string | null;
  landing_design_id: string | null;
  theme: ReturnType<typeof resolveTheme> | null;
  custom_template: {
    id: string;
    name: string;
    sanitized_html: string;
  } | null;
  exe: { id: string; filename: string; size_bytes: number } | null;
  dll: { id: string; filename: string; size_bytes: number } | null;
  single: { id: string; filename: string; size_bytes: number } | null;
  logo_data_url: string | null;
};

export class PublicShareError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export type PublicShareState =
  | "active"
  | "revoked"
  | "expired"
  | "deleted"
  | "not_found";

export function publicShareState(row: {
  revoked_at: string | null;
  deleted_at: string | null;
  expires_at: string | null;
}): PublicShareState {
  if (row.deleted_at) return "deleted";
  if (row.revoked_at) return "revoked";
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return "expired";
  }
  return "active";
}

export async function getPublicShare(publicId: string): Promise<PublicShare> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(publicId)) {
    throw new PublicShareError(404, "Share not found.");
  }

  const share = (
    await db.query(
      `SELECT s.id, s.public_id, s.workspace_id, s.title, s.description,
              s.access_mode, s.expires_at, s.revoked_at, s.deleted_at,
              s.landing_config, s.theme_id, s.landing_design_id,
              t.config AS theme_config,
              ct.id AS custom_template_id,
              ct.name AS custom_template_name,
              ct.sanitized_html AS custom_template_html,
              ia.image_data AS logo_data,
              ia.content_type AS logo_content_type
         FROM shares s
         LEFT JOIN themes t
           ON t.workspace_id = s.workspace_id
          AND t.id = s.theme_id
         LEFT JOIN landing_designs ld
           ON ld.workspace_id = s.workspace_id
          AND ld.id = s.landing_design_id
         LEFT JOIN custom_templates ct
           ON ct.workspace_id = ld.workspace_id
          AND ct.id = ld.template_id
         LEFT JOIN image_assets ia
           ON ia.workspace_id = ld.workspace_id
          AND ia.id = ld.logo_image_id
        WHERE s.public_id = $1
        LIMIT 1`,
      [publicId]
    )
  ).rows[0];

  if (!share) {
    throw new PublicShareError(404, "Share not found.");
  }

  // Fire-and-forget view counter. Never blocks or fails a render.
  // Counts page loads, not unique visitors -- see migration comment
  // database/migrations/20261215_shares_view_tracking.sql.
  void db.query(
    `UPDATE shares
        SET view_count = view_count + 1,
            last_viewed_at = NOW()
      WHERE public_id = $1
        AND deleted_at IS NULL
        AND revoked_at IS NULL`,
    [publicId]
  ).catch(() => { /* swallow: view counting must not fail a render */ });

  const artifacts = (
    await db.query(
      `SELECT a.id, a.filename, a.size_bytes
         FROM share_artifacts sa
         JOIN artifacts a
           ON a.workspace_id = sa.workspace_id
          AND a.id = sa.artifact_id
        WHERE sa.workspace_id = $1
          AND sa.share_id = $2`,
      [share.workspace_id, share.id]
    )
  ).rows;

  function pickFile(ext: ".exe" | ".dll") {
    const hit = artifacts.find(
      (a: { filename: string }) =>
        typeof a.filename === "string" &&
        a.filename.toLowerCase().endsWith(ext)
    );
    return hit
      ? {
          id: String(hit.id),
          filename: String(hit.filename),
          size_bytes: Number(hit.size_bytes),
        }
      : null;
  }

  const theme = share.theme_config
    ? resolveTheme(share.theme_config)
    : null;

  return {
    id: String(share.id),
    public_id: String(share.public_id),
    workspace_id: String(share.workspace_id),
    title: String(share.title),
    description: share.description == null ? null : String(share.description),
    access_mode: share.access_mode,
    expires_at: share.expires_at == null ? null : String(share.expires_at),
    revoked_at: share.revoked_at == null ? null : String(share.revoked_at),
    deleted_at: share.deleted_at == null ? null : String(share.deleted_at),
    landing_config:
      (share.landing_config && typeof share.landing_config === "object")
        ? share.landing_config
        : {},
    theme_id: share.theme_id == null ? null : String(share.theme_id),
    landing_design_id: share.landing_design_id == null ? null : String(share.landing_design_id),
    theme,
    custom_template: share.custom_template_id
      ? {
          id: String(share.custom_template_id),
          name: String(share.custom_template_name ?? ""),
          sanitized_html: String(share.custom_template_html ?? ""),
        }
      : null,
    exe: pickFile(".exe"),
    dll: pickFile(".dll"),
    single: (() => {
      const exe = pickFile(".exe");
      const dll = pickFile(".dll");
      if (exe || dll) return null;
      if (artifacts.length !== 1) return null;
      const a = artifacts[0] as { id: string; filename: string; size_bytes: number };
      return { id: String(a.id), filename: String(a.filename), size_bytes: Number(a.size_bytes) };
    })(),
    logo_data_url:
      share.logo_data && share.logo_content_type
        ? `data:${share.logo_content_type};base64,${Buffer.from(share.logo_data).toString("base64")}`
        : null,
  };
}
