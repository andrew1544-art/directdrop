CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    disabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (email = lower(email))
);

CREATE TABLE IF NOT EXISTS workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspace_members (
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    user_id UUID NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('owner','admin','member')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS themes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    name TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS artifacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    created_by UUID NOT NULL,
    filename TEXT NOT NULL,
    object_key TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
    publisher TEXT,
    signature_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (signature_status IN (
            'pending','verified','unsigned','invalid','untrusted'
        )),
    scan_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (scan_status IN (
            'pending','clean','infected','failed'
        )),
    distribution_status TEXT NOT NULL DEFAULT 'quarantined'
        CHECK (distribution_status IN (
            'quarantined','approved','blocked'
        )),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, created_by)
        REFERENCES workspace_members(workspace_id, user_id),
    CHECK (
        distribution_status <> 'approved'
        OR (
            scan_status = 'clean'
            AND signature_status = 'verified'
        )
    )
);

CREATE TABLE IF NOT EXISTS shares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    public_id TEXT NOT NULL UNIQUE,
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    created_by UUID NOT NULL,
    theme_id UUID,
    title TEXT NOT NULL,
    description TEXT,
    access_mode TEXT NOT NULL DEFAULT 'password'
        CHECK (access_mode IN ('public','password','email-gate')),
    password_hash TEXT,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    landing_config JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, created_by)
        REFERENCES workspace_members(workspace_id, user_id),
    FOREIGN KEY (workspace_id, theme_id)
        REFERENCES themes(workspace_id, id),
    CHECK (
        access_mode <> 'password'
        OR password_hash IS NOT NULL
    )
);

CREATE TABLE IF NOT EXISTS share_artifacts (
    workspace_id UUID NOT NULL,
    share_id UUID NOT NULL,
    artifact_id UUID NOT NULL,
    PRIMARY KEY (share_id, artifact_id),
    FOREIGN KEY (workspace_id, share_id)
        REFERENCES shares(workspace_id, id),
    FOREIGN KEY (workspace_id, artifact_id)
        REFERENCES artifacts(workspace_id, id)
);

CREATE TABLE IF NOT EXISTS download_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    share_id UUID NOT NULL,
    artifact_id UUID NOT NULL,
    event_type TEXT NOT NULL
        CHECK (event_type IN (
            'requested','authorized','denied','completed'
        )),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (workspace_id, share_id)
        REFERENCES shares(workspace_id, id),
    FOREIGN KEY (workspace_id, artifact_id)
        REFERENCES artifacts(workspace_id, id),
    FOREIGN KEY (share_id, artifact_id)
        REFERENCES share_artifacts(share_id, artifact_id)
);

CREATE TABLE IF NOT EXISTS audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id),
    actor_id UUID REFERENCES users(id),
    action TEXT NOT NULL,
    outcome TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shares_workspace
    ON shares(workspace_id);

CREATE INDEX IF NOT EXISTS idx_artifacts_workspace
    ON artifacts(workspace_id);

CREATE INDEX IF NOT EXISTS idx_download_events_share
    ON download_events(share_id, created_at);

CREATE INDEX IF NOT EXISTS idx_audit_workspace
    ON audit_events(workspace_id, created_at);