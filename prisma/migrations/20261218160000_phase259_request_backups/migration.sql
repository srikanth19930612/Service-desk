-- Phase 259: backup technicians who take a technician's requests for a period.
CREATE TABLE "RequestDelegation" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "backupId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestDelegation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RequestDelegation_technicianId_startsAt_endsAt_idx" ON "RequestDelegation"("technicianId", "startsAt", "endsAt");
CREATE INDEX "RequestDelegation_backupId_idx" ON "RequestDelegation"("backupId");

ALTER TABLE "RequestDelegation" ADD CONSTRAINT "RequestDelegation_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RequestDelegation" ADD CONSTRAINT "RequestDelegation_backupId_fkey" FOREIGN KEY ("backupId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;