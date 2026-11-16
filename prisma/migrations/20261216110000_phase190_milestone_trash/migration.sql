-- Phase 190: a project's Trashed Milestones, as in the reference: deleting a milestone moves it,
-- with its tasks, to the trash, from where it is restored or deleted for good (after 30 days by
-- itself). New nullable columns only; no rows change.
ALTER TABLE "ProjectMilestone" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "ProjectTask" ADD COLUMN "trashedAt" TIMESTAMP(3);
