CREATE TABLE publisher_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL
        REFERENCES workspaces(id),

    publisher_name TEXT NOT NULL
        CHECK (
            char_length(publisher_name) BETWEEN 1 AND 160
        ),

    fingerprint TEXT NOT NULL
        CHECK (
            fingerprint ~ '^[a-f0-9]{64}$'
        ),

    public_key_pem TEXT NOT NULL
        CHECK (
            char_length(public_key_pem) BETWEEN 1 AND 8192
            AND public_key_pem LIKE
                '-----BEGIN PUBLIC KEY-----%'
            AND public_key_pem NOT LIKE
                '%PRIVATE KEY%'
        ),

    algorithm TEXT NOT NULL DEFAULT 'ed25519'
        CHECK (algorithm = 'ed25519'),

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN ('pending','authorized','revoked')
        ),

    created_by UUID NOT NULL,

    authorized_by UUID,
    authorized_at TIMESTAMPTZ,

    revoked_by UUID,
    revoked_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (workspace_id,fingerprint),
    UNIQUE (workspace_id,id),

    FOREIGN KEY (workspace_id,created_by)
        REFERENCES workspace_members(workspace_id,user_id),

    FOREIGN KEY (workspace_id,authorized_by)
        REFERENCES workspace_members(workspace_id,user_id),

    FOREIGN KEY (workspace_id,revoked_by)
        REFERENCES workspace_members(workspace_id,user_id),

    CHECK (
        status <> 'authorized'
        OR (
            authorized_by IS NOT NULL
            AND authorized_at IS NOT NULL
            AND revoked_at IS NULL
            AND revoked_by IS NULL
        )
    ),

    CHECK (
        status <> 'revoked'
        OR (
            revoked_by IS NOT NULL
            AND revoked_at IS NOT NULL
        )
    ),

    CHECK (
        status <> 'pending'
        OR (
            authorized_by IS NULL
            AND authorized_at IS NULL
            AND revoked_by IS NULL
            AND revoked_at IS NULL
        )
    )
);

CREATE INDEX publisher_keys_workspace_status_idx
    ON publisher_keys(workspace_id,status);

CREATE INDEX publisher_keys_workspace_created_idx
    ON publisher_keys(workspace_id,created_at DESC);