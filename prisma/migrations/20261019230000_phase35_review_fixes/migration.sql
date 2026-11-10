-- AlterTable
ALTER TABLE "Solution" ADD COLUMN     "contentEditorIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "SolutionRevision" ADD COLUMN     "contentEditorIds" TEXT[] DEFAULT ARRAY[]::TEXT[];


-- Content already waiting for approval was written by its author.
UPDATE "Solution" SET "contentEditorIds" = ARRAY["authorId"] WHERE "status" IN ('DRAFT', 'PENDING_APPROVAL', 'REJECTED') AND "authorId" IS NOT NULL;
UPDATE "SolutionRevision" SET "contentEditorIds" = ARRAY["authorId"] WHERE "status" = 'PENDING' AND "authorId" IS NOT NULL;
