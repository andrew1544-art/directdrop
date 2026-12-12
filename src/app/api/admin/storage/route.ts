import { z } from "zod";

import { db } from "@/lib/db";
import { seal } from "@/lib/secret-box";
import { resetStorageConfigCache } from "@/lib/storage";
import { probeStorage, StorageProbeError } from "@/lib/storage-probe";
import {
    adminReply,
    adminFailure,
    authorizeInstanceAdmin,
    readAdminJson,
    AdminApiError,
} from "@/lib/admin-api";

const envSchema = z.object({
    S3_ENDPOINT: z.string().url(),
    S3_REGION: z.string().min(1),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_BUCKET: z.string().min(3),
});

const bodySchema = z.object({
    endpoint: z.string().url(),
    bucket: z.string().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/),
    region: z.string().min(1).default("auto"),
    accessKeyId: z.string().min(1).max(256),
    secretAccessKey: z.string().min(1).max(512),
    forcePathStyle: z.boolean().default(false),
}).strict();

export async function GET(request: Request) {
    try {
        await authorizeInstanceAdmin(request, false);

        const envComplete = envSchema.safeParse(process.env).success;

        const result = await db.query(
            `SELECT s3_endpoint, s3_bucket, s3_region, s3_force_path_style,
                    s3_access_key_id_enc IS NOT NULL AS has_key,
                    s3_secret_access_key_enc IS NOT NULL AS has_secret,
                    updated_at, updated_by,
                    (SELECT email FROM users u WHERE u.id = s.updated_by) AS updated_by_email
               FROM instance_settings s
              WHERE singleton = TRUE
              LIMIT 1`
        );
        const row = result.rows[0] ?? null;

        const dbConfigured = Boolean(
            row && row.s3_endpoint && row.s3_bucket && row.s3_region && row.has_key && row.has_secret
        );

        const source: "env" | "db" | "none" =
            envComplete ? "env" : dbConfigured ? "db" : "none";

        return adminReply(200, {
            configured: source !== "none",
            source,
            env_complete: envComplete,
            db: row ? {
                endpoint: row.s3_endpoint ?? null,
                bucket: row.s3_bucket ?? null,
                region: row.s3_region ?? null,
                forcePathStyle: Boolean(row.s3_force_path_style),
                hasAccessKey: Boolean(row.has_key),
                hasSecret: Boolean(row.has_secret),
                updatedAt: row.updated_at ?? null,
                updatedByEmail: row.updated_by_email ?? null,
            } : null,
        });
    } catch (error) {
        return adminFailure(error);
    }
}

export async function POST(request: Request) {
    try {
        const { userId } = await authorizeInstanceAdmin(request, true);
        const raw = await readAdminJson(request);
        const parsed = bodySchema.safeParse(raw);
        if (!parsed.success) {
            throw new AdminApiError(400, "Invalid storage configuration.");
        }
        const input = parsed.data;

        try {
            await probeStorage(input);
        } catch (e) {
            if (e instanceof StorageProbeError) {
                throw new AdminApiError(400, e.message);
            }
            throw e;
        }

        await db.query(
            `INSERT INTO instance_settings
                (singleton, s3_endpoint, s3_bucket, s3_region,
                 s3_access_key_id_enc, s3_secret_access_key_enc,
                 s3_force_path_style, updated_at, updated_by)
             VALUES (TRUE, $1, $2, $3, $4, $5, $6, NOW(), $7)
             ON CONFLICT (singleton) DO UPDATE SET
                s3_endpoint = EXCLUDED.s3_endpoint,
                s3_bucket = EXCLUDED.s3_bucket,
                s3_region = EXCLUDED.s3_region,
                s3_access_key_id_enc = EXCLUDED.s3_access_key_id_enc,
                s3_secret_access_key_enc = EXCLUDED.s3_secret_access_key_enc,
                s3_force_path_style = EXCLUDED.s3_force_path_style,
                updated_at = NOW(),
                updated_by = EXCLUDED.updated_by`,
            [
                input.endpoint,
                input.bucket,
                input.region,
                seal(input.accessKeyId),
                seal(input.secretAccessKey),
                input.forcePathStyle,
                userId,
            ]
        );

        resetStorageConfigCache();

        return adminReply(200, { ok: true, configured: true });
    } catch (error) {
        return adminFailure(error);
    }
}