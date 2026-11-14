-- Phase 181: files on one project milestone or one project task, in the same Attachment table
-- (still one owner per file). New nullable columns only; no rows change.
ALTER TABLE "Attachment" ADD COLUMN "milestoneId" TEXT,
ADD COLUMN "projectTaskId" TEXT;

-- A milestone's or task's files are listed on its own page.
CREATE INDEX "Attachment_milestoneId_idx" ON "Attachment"("milestoneId");
CREATE INDEX "Attachment_projectTaskId_idx" ON "Attachment"("projectTaskId");

-- A file goes with its milestone or task (the delete removes the stored file too).
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "ProjectMilestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_projectTaskId_fkey" FOREIGN KEY ("projectTaskId") REFERENCES "ProjectTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
