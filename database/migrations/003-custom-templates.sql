CREATE TABLE custom_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL
        REFERENCES workspaces(id),

    created_by UUID NOT NULL,

    name TEXT NOT NULL
        CHECK(char_length(name) BETWEEN 1 AND 100),

    filename TEXT NOT NULL
        CHECK(char_length(filename) BETWEEN 1 AND 180),

    sanitized_html TEXT NOT NULL,

    sha256 TEXT NOT NULL
        CHECK(sha256 ~ '^[a-f0-9]{64}$'),

    size_bytes INTEGER NOT NULL
        CHECK(size_bytes BETWEEN 1 AND 262144),

    sanitized BOOLEAN NOT NULL,

    status TEXT NOT NULL DEFAULT 'draft'
        CHECK(status = 'draft'),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(workspace_id,id),

    FOREIGN KEY(workspace_id,created_by)
        REFERENCES workspace_members(workspace_id,user_id),

    CHECK(octet_length(sanitized_html)=size_bytes)
);

CREATE INDEX custom_templates_workspace_created_idx
    ON custom_templates(workspace_id,created_at DESC);