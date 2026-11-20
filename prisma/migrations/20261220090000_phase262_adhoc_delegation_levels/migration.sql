-- Phase 262: ad-hoc delegation of a single problem, change or release approval by its approver.
ALTER TABLE "ProblemApproval" ADD COLUMN "delegatedToId" TEXT;
ALTER TABLE "ProblemApproval" ADD COLUMN "delegatedAt" TIMESTAMP(3);
ALTER TABLE "ChangeApproval" ADD COLUMN "delegatedToId" TEXT;
ALTER TABLE "ChangeApproval" ADD COLUMN "delegatedAt" TIMESTAMP(3);
ALTER TABLE "ReleaseApproval" ADD COLUMN "delegatedToId" TEXT;
ALTER TABLE "ReleaseApproval" ADD COLUMN "delegatedAt" TIMESTAMP(3);

ALTER TABLE "ProblemApproval" ADD CONSTRAINT "ProblemApproval_delegatedToId_fkey" FOREIGN KEY ("delegatedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChangeApproval" ADD CONSTRAINT "ChangeApproval_delegatedToId_fkey" FOREIGN KEY ("delegatedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReleaseApproval" ADD CONSTRAINT "ReleaseApproval_delegatedToId_fkey" FOREIGN KEY ("delegatedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
