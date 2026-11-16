-- Phase 185: a project member's User Status (Active or Inactive), as in the reference. Every
-- existing member stays active; no rows change otherwise.
ALTER TABLE "ProjectMember" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
