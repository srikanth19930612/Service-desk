-- Phase 201: a release's Impact details and Checklist on its Planning stage, as the reference has
-- them. Two empty columns; no rows change.
ALTER TABLE "Release" ADD COLUMN "impactDetails" TEXT,
ADD COLUMN "checklist" TEXT;
