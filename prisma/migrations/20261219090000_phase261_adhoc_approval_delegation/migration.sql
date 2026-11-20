-- Phase 261: ad-hoc delegation of a single request approval by its approver.
ALTER TABLE "Approval" ADD COLUMN "delegatedToId" TEXT;
ALTER TABLE "Approval" ADD COLUMN "delegatedAt" TIMESTAMP(3);

ALTER TABLE "Approval" ADD CONSTRAINT "Approval_delegatedToId_fkey" FOREIGN KEY ("delegatedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;