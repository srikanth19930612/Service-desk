-- Phase 179: files on problems, changes, releases and projects, in the same Attachment table as
-- request and solution files (one owner per file). New nullable columns only; no rows change.
ALTER TABLE "Attachment" ADD COLUMN "changeId" TEXT,
ADD COLUMN "problemId" TEXT,
ADD COLUMN "projectId" TEXT,
ADD COLUMN "releaseId" TEXT;

-- A record's files are listed on its page.
CREATE INDEX "Attachment_problemId_idx" ON "Attachment"("problemId");
CREATE INDEX "Attachment_changeId_idx" ON "Attachment"("changeId");
CREATE INDEX "Attachment_releaseId_idx" ON "Attachment"("releaseId");
CREATE INDEX "Attachment_projectId_idx" ON "Attachment"("projectId");

-- A file goes with its record (the trash keeps both; deleting for good removes both).
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
