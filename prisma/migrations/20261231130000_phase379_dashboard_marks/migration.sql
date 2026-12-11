-- Phase 379: each person's favourite and pinned dashboards.
ALTER TABLE "User" ADD COLUMN "dashboardMarks" JSONB;
