CREATE TABLE landing_designs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL
        REFERENCES workspaces(id),

    created_by UUID NOT NULL,

    name TEXT NOT NULL
        CHECK (char_length(name) BETWEEN 1 AND 100),

    design_type TEXT NOT NULL
        CHECK (design_type IN ('theme','custom')),

    theme_id UUID,

    template_id UUID,

    logo_image_id UUID,

    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status = 'draft'),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (workspace_id,id),

    FOREIGN KEY (workspace_id,created_by)
        REFERENCES workspace_members(
            workspace_id,user_id
        ),

    FOREIGN KEY (workspace_id,theme_id)
        REFERENCES themes(workspace_id,id)
        ON DELETE RESTRICT,

    FOREIGN KEY (workspace_id,template_id)
        REFERENCES custom_templates(workspace_id,id)
        ON DELETE RESTRICT,

    FOREIGN KEY (workspace_id,logo_image_id)
        REFERENCES image_assets(workspace_id,id)
        ON DELETE RESTRICT,

    CHECK (
        (
            design_type = 'theme'
            AND theme_id IS NOT NULL
            AND template_id IS NULL
        )
        OR
        (
            design_type = 'custom'
            AND template_id IS NOT NULL
            AND theme_id IS NULL
        )
    )
);

CREATE INDEX landing_designs_workspace_created_idx
    ON landing_designs(workspace_id,created_at DESC);

CREATE INDEX landing_designs_theme_idx
    ON landing_designs(workspace_id,theme_id);

CREATE INDEX landing_designs_template_idx
    ON landing_designs(workspace_id,template_id);

CREATE INDEX landing_designs_logo_idx
    ON landing_designs(workspace_id,logo_image_id);