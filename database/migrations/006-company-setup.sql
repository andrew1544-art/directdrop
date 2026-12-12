CREATE TABLE installation_setup (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE
        CHECK (singleton = TRUE),

    completed BOOLEAN NOT NULL DEFAULT FALSE,

    completed_at TIMESTAMPTZ,

    CHECK (
        (completed = FALSE AND completed_at IS NULL)
        OR
        (completed = TRUE AND completed_at IS NOT NULL)
    )
);

INSERT INTO installation_setup (
    singleton,
    completed,
    completed_at
)
SELECT
    TRUE,
    EXISTS (SELECT 1 FROM users)
        OR EXISTS (SELECT 1 FROM workspaces),
    CASE
        WHEN EXISTS (SELECT 1 FROM users)
          OR EXISTS (SELECT 1 FROM workspaces)
        THEN NOW()
        ELSE NULL
    END;