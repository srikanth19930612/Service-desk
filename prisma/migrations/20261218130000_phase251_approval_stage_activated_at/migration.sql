-- Phase 251: when an approval stage became active, so approval reminders wait from when its approvers were asked.
ALTER TABLE "ApprovalStage" ADD COLUMN "activatedAt" TIMESTAMP(3);
