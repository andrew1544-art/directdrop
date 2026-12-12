-- Self-distribution install: unsigned (but scan-clean) PE artifacts
-- may be shared when the workspace has self_distribution_allowed = true.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS self_distribution_allowed boolean NOT NULL DEFAULT true;
