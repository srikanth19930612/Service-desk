-- Phase 40: unread requests in bold for their technician.
ALTER TABLE "Request" ADD COLUMN "technicianSeenAt" TIMESTAMP(3);
-- Requests assigned before this count as read: only new activity shows in bold.
UPDATE "Request" SET "technicianSeenAt" = "lastActivityAt" WHERE "technicianId" IS NOT NULL;
