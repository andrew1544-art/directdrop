-- Instance-level settings. Singleton row (singleton=true), created on first
-- write. Currently used for admin-configured S3/R2 storage; the env vars
-- (S3_ENDPOINT, S3_BUCKET, ...) remain the primary source and take precedence
-- when fully present (see src/lib/storage.ts). This table is the DB fallback
-- for self-hosters who configured storage through the dashboard panel.
--
-- Secrets are stored ENCRYPTED (AES-256-GCM, key derived from AUTH_SECRET).
-- See src/lib/secret-box.ts. Never store plaintext here.

CREATE TABLE IF NOT EXISTS instance_settings (
    singleton                   BOOLEAN PRIMARY KEY DEFAULT TRUE,
    s3_endpoint                 TEXT,
    s3_bucket                   TEXT,
    s3_region                   TEXT,
    s3_access_key_id_enc        TEXT,
    s3_secret_access_key_enc    TEXT,
    s3_force_path_style         BOOLEAN,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  UUID REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT instance_settings_singleton CHECK (singleton = TRUE)
);