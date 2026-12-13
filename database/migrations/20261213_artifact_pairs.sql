-- Pair (side-loader) support: an EXE + DLL uploaded together as one unit.
--
-- artifact_pairs links two artifacts in the same workspace. The pair itself
-- is the first-class product concept ("sideloader pair"); a share can be
-- created from a pair directly, in which case shares.artifact_pair_id records
-- the provenance so the UI can show "Pair: <name>" instead of two loose files.
--
-- Both artifact FKs cascade with the artifact (deleting an artifact deletes
-- the pair). The share FK is SET NULL so deleting a pair does not delete
-- historical shares — they keep their share_artifacts rows.
--
-- Name uniqueness per workspace prevents accidental duplicate "my-loader"
-- pairs. That's a UX guarantee, not a data-integrity one; easy to relax.

CREATE TABLE IF NOT EXISTS artifact_pairs (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    exe_artifact_id   UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
    dll_artifact_id   UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
    name              TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT artifact_pairs_distinct_files
        CHECK (exe_artifact_id <> dll_artifact_id),
    UNIQUE (workspace_id, name)
);

CREATE INDEX IF NOT EXISTS artifact_pairs_workspace_idx
    ON artifact_pairs(workspace_id);

ALTER TABLE shares
    ADD COLUMN IF NOT EXISTS artifact_pair_id UUID
    REFERENCES artifact_pairs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS shares_artifact_pair_id_idx
    ON shares(artifact_pair_id);