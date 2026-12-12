CREATE TABLE image_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL
        REFERENCES workspaces(id),

    created_by UUID NOT NULL,

    filename TEXT NOT NULL
        CHECK (char_length(filename) BETWEEN 1 AND 180),

    content_type TEXT NOT NULL
        DEFAULT 'image/webp'
        CHECK (content_type = 'image/webp'),

    image_data BYTEA NOT NULL,

    width INTEGER NOT NULL
        CHECK (width BETWEEN 1 AND 2048),

    height INTEGER NOT NULL
        CHECK (height BETWEEN 1 AND 2048),

    size_bytes INTEGER NOT NULL
        CHECK (size_bytes BETWEEN 1 AND 2097152),

    sha256 TEXT NOT NULL
        CHECK (sha256 ~ '^[a-f0-9]{64}$'),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (workspace_id,id),

    FOREIGN KEY (workspace_id,created_by)
        REFERENCES workspace_members(workspace_id,user_id),

    CHECK (octet_length(image_data)=size_bytes),

    CHECK (width*height <= 4194304)
);

CREATE INDEX image_assets_workspace_created_idx
    ON image_assets(workspace_id,created_at DESC);