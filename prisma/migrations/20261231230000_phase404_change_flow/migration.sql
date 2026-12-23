-- Phase 404: change workflows with their own statuses, conditions and steps that move a change on
-- by themselves (the Standard change request workflow). Three empty additions; no row changes.
ALTER TABLE "StageStatus" ADD COLUMN "listedOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ChangeWorkflow" ADD COLUMN "flow" JSONB;
ALTER TABLE "ChangeApprovalLevel" ADD COLUMN "flowStepId" TEXT;
