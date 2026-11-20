-- Phase 270: reminders when a change's or a release's Next review on comes. Each record keeps
-- the review date its reminder was sent for; dates already past are marked as dealt with, so
-- the first run sends no old news.
ALTER TABLE "Change" ADD COLUMN     "reviewSentFor" TIMESTAMP(3);
ALTER TABLE "Release" ADD COLUMN     "reviewSentFor" TIMESTAMP(3);

UPDATE "Change" SET "reviewSentFor" = "nextReviewAt" WHERE "nextReviewAt" <= now();
UPDATE "Release" SET "reviewSentFor" = "nextReviewAt" WHERE "nextReviewAt" <= now();