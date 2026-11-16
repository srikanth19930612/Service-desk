-- Phase 188: files on request tasks and on problem, change and release tasks, in the same
-- Attachment table (still one owner per file). New nullable columns only; no rows change.
ALTER TABLE "Attachment" ADD COLUMN "requestTaskId" TEXT,
ADD COLUMN "workTaskId" TEXT;

-- A task's files are listed on its own page.
CREATE INDEX "Attachment_requestTaskId_idx" ON "Attachment"("requestTaskId");
CREATE INDEX "Attachment_workTaskId_idx" ON "Attachment"("workTaskId");

-- A file goes with its task (deleting the task removes the stored file too).
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_requestTaskId_fkey" FOREIGN KEY ("requestTaskId") REFERENCES "RequestTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_workTaskId_fkey" FOREIGN KEY ("workTaskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
