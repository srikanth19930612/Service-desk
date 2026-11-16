-- Phase 187: a project task remembers the task template it was added from (the project's "Add task
-- from template"), shown on the task's page and in the Tasks tab's List view. New nullable column;
-- no rows change.
ALTER TABLE "ProjectTask" ADD COLUMN "templateId" TEXT;

CREATE INDEX "ProjectTask_templateId_idx" ON "ProjectTask"("templateId");

-- Deleting the task template keeps its tasks; they just no longer name it.
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
