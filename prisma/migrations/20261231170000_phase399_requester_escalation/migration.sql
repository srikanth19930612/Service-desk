-- Phase 399: a requester's escalation from the portal (one open at a time).
-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "escalationRaisedAt" TIMESTAMP(3),
ADD COLUMN     "escalationRaisedById" TEXT,
ADD COLUMN     "escalationReason" TEXT,
ADD COLUMN     "escalationToGroupId" TEXT,
ADD COLUMN     "escalationToIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_escalationRaisedById_fkey" FOREIGN KEY ("escalationRaisedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

