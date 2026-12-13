-- Demo mode (HOSTED_SCANNING_DISABLED=true) maps scan_status='skipped' to
-- distribution_status='approved'. The artifacts_check constraint currently
-- requires scan_status='clean' when distribution_status='approved', which
-- blocks the demo-mode path. Extend the constraint to also allow
-- scan_status='skipped' when distribution_status='approved'.
--
-- Security note: the approval policy in src/lib/approval-policy.ts still
-- gates the share-creation path — 'skipped' is only accepted when
-- HOSTED_SCANNING_DISABLED=true (evaluateSelfDistributionApproval). This
-- constraint change does NOT open a hole: a 'skipped+approved' row can only
-- be created when the flag is set (see quarantine.ts) and can only be shared
-- when the flag is set. If the flag is turned off, existing skipped rows
-- remain but are unusable for new shares.

ALTER TABLE artifacts
  DROP CONSTRAINT IF EXISTS artifacts_check;

ALTER TABLE artifacts
  ADD CONSTRAINT artifacts_check CHECK (
    distribution_status <> 'approved'
    OR scan_status = 'clean'
    OR scan_status = 'skipped'
  );