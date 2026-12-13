-- Demo mode (HOSTED_SCANNING_DISABLED=true) records scan_status='skipped'
-- for uploads that never reached ClamAV. The existing artifacts_scan_status
-- constraint enumerates only ('pending','clean','infected','failed'), which
-- rejects the skipped value at insert time — so demo-mode uploads fail with
-- a check-constraint violation before they reach the app.
--
-- Extend the enum to include 'skipped'. Security note: the share-creation
-- gate in approval-policy only accepts 'skipped' when HOSTED_SCANNING_DISABLED
-- is set, so adding the enum value does not open a hole — it makes the demo
-- path consistent with the rest of the code.

ALTER TABLE artifacts
  DROP CONSTRAINT IF EXISTS artifacts_scan_status_check;

ALTER TABLE artifacts
  ADD CONSTRAINT artifacts_scan_status_check CHECK (
    scan_status = ANY (ARRAY['pending','clean','infected','failed','skipped'])
  );