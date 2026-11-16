-- Phase 189: when a project went to the trash, so the trash can say when and delete for good the
-- projects there more than 30 days. One new nullable column; no rows are deleted here.
ALTER TABLE "Project" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Projects already in the trash count from now: they keep the full 30 days before the purge.
UPDATE "Project" SET "deletedAt" = CURRENT_TIMESTAMP WHERE "isDeleted" = true;
