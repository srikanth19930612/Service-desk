-- Phase 153: contracts saved as drafts, and when each went to the trash (deleted for good 30 days later).
ALTER TABLE "Contract" ADD COLUMN "deletedAt" TIMESTAMP(3),
ADD COLUMN "isDraft" BOOLEAN NOT NULL DEFAULT false;

-- Contracts already in the trash count from their last change.
UPDATE "Contract" SET "deletedAt" = "updatedAt" WHERE "isDeleted" = true;
