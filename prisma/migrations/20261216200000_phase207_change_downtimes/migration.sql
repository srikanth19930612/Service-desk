-- Phase 207: a change's own downtimes (Planning > Downtime schedule), as the reference has them.
-- One empty column on downtimes with its index and key; no rows change (a change's downtime window
-- on its form stays as it is).

-- AlterTable
ALTER TABLE "CiDowntime" ADD COLUMN     "changeId" TEXT;

-- CreateIndex
CREATE INDEX "CiDowntime_changeId_idx" ON "CiDowntime"("changeId");

-- AddForeignKey
ALTER TABLE "CiDowntime" ADD CONSTRAINT "CiDowntime_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;
