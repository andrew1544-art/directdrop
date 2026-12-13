-- Track view counts on public shares.
--
-- Increment happens server-side in getPublicShare (src/lib/public-shares.ts)
-- on each /d/[id] render. Fire-and-forget UPDATE, never blocks the render.
--
-- Caveat: counts page loads, not unique visitors. RSC re-render on hydration
-- may double-count rapid reloads. Acceptable for v1 -- a sessionStorage guard
-- on the client could reduce this in a future pass.
--
-- last_viewed_at is set on each successful increment; useful for "last seen"
-- display in the Share management UI.
BEGIN;

ALTER TABLE shares
  ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE shares
  ADD COLUMN IF NOT EXISTS last_viewed_at TIMESTAMPTZ;

COMMIT;