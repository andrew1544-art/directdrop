CREATE TABLE installation_setup_attempts (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE
        CHECK (singleton = TRUE),

    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO installation_setup_attempts(singleton)
VALUES(TRUE);