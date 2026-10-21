-- Milestones already marked reached take the Closed project status (others stay Open).
UPDATE "ProjectMilestone" SET "statusId" = 'pstatus_closed' WHERE "done" = true;
