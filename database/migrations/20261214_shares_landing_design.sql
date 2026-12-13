-- 20261214_shares_landing_design.sql
-- Phase 0: link shares to landing_designs.
-- NULL  = built-in rendering (current behavior)
-- <id>  = render the design's theme or custom template
-- Idempotent: safe to re-run.
BEGIN;

ALTER TABLE shares
  ADD COLUMN IF NOT EXISTS landing_design_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'shares_workspace_landing_design_fkey'
  ) THEN
    ALTER TABLE shares
      ADD CONSTRAINT shares_workspace_landing_design_fkey
      FOREIGN KEY (workspace_id, landing_design_id)
      REFERENCES landing_designs(workspace_id, id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS shares_landing_design_idx
  ON shares(workspace_id, landing_design_id);

COMMIT;