-- Phase 191: who added each project milestone (the Milestones tab's List view and Table settings
-- show and sort by Created by, as the reference does). Existing milestones take the person from
-- their "milestone.created" history line; ones made from a template or a copy have none and stay
-- empty. Adds a column and fills it; no rows are deleted.
ALTER TABLE "ProjectMilestone" ADD COLUMN "createdById" TEXT;

ALTER TABLE "ProjectMilestone" ADD CONSTRAINT "ProjectMilestone_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "ProjectMilestone" m
SET "createdById" = a."actorId"
FROM "AuditLog" a
WHERE a."entityType" = 'ProjectMilestone'
  AND a."entityId" = m.id
  AND a.action = 'milestone.created'
  AND a."actorId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "User" u WHERE u.id = a."actorId");
