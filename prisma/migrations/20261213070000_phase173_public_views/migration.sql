-- Phase 173: a saved view can be public (everyone who sees the list) or private (its owner only).
-- Existing views (the request list's) stay private.
ALTER TABLE "SavedView" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;

-- Public views of a list are read on every visit to it.
CREATE INDEX "SavedView_module_isPublic_idx" ON "SavedView"("module", "isPublic");
