-- Phase 198: a problem's, change's or release's task remembers the task template it was added from (Add task from template). One nullable column, its index and foreign key; no rows change.
ALTER TABLE "WorkTask" ADD COLUMN "templateId" TEXT;
CREATE INDEX "WorkTask_templateId_idx" ON "WorkTask"("templateId");
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;