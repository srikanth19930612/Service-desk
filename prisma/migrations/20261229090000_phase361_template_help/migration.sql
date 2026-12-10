-- Phase 361: a help card per request template (title and plain-text body), shown with the portal's new-request form.
ALTER TABLE "RequestTemplate" ADD COLUMN "helpTitle" TEXT,
ADD COLUMN "helpBody" TEXT;
