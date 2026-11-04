-- AlterTable
ALTER TABLE "StageRole" ADD COLUMN     "addApprovals" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "deleteApprovals" BOOLEAN NOT NULL DEFAULT false;


-- The release manager and engineer keep adding and deleting approval levels, as they could in Phase 134.
UPDATE "StageRole" SET "addApprovals" = true, "deleteApprovals" = true WHERE "module" = 'RELEASE' AND "systemKey" IN ('manager', 'engineer');
