-- Self-distribution: allow distribution_status='approved' when scan_status='clean'
-- regardless of signature status. Unsigned PE files that pass a clean scan are
-- approved by the self-distribution policy; the previous constraint required
-- signature='verified' and blocked every self-distributed file.
--
-- The stricter path is enforced at the API level via
-- workspaces.self_distribution_allowed (see evaluateSelfDistributionApproval).

ALTER TABLE artifacts
  DROP CONSTRAINT IF EXISTS artifacts_check;

ALTER TABLE artifacts
  ADD CONSTRAINT artifacts_check CHECK (
    distribution_status <> 'approved'
    OR scan_status = 'clean'
  );
