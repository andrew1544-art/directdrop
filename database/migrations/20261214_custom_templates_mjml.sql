-- 20261214_custom_templates_mjml.sql
-- Phase 2: store the MJML source for templates that were rebuilt to MJML.
-- NULL for pure-HTML templates. Sanitized_html remains the render source of truth.
-- Idempotent: safe to re-run.
BEGIN;

ALTER TABLE custom_templates
  ADD COLUMN IF NOT EXISTS mjml_source text;

COMMIT;