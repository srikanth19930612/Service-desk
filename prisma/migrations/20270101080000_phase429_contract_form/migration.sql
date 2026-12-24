-- Phase 429: the contract form in six steps: the contact, scope, service levels, visit cycles,
-- staffing, billing and renewal terms of a service contract, the equipment it covers and its
-- response and resolution times by priority (each kept as an SLA the contract owns). Adds only;
-- every new column is optional or has a default, so existing contracts are unchanged.
-- AlterTable
ALTER TABLE "ServiceContract" ADD COLUMN     "agreementUrl" TEXT,
ADD COLUMN     "billingNotes" TEXT,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "contractNo" TEXT,
ADD COLUMN     "engineersPerShift" INTEGER,
ADD COLUMN     "escalationNotes" TEXT,
ADD COLUMN     "exclusions" TEXT,
ADD COLUMN     "firstVisitOn" TIMESTAMP(3),
ADD COLUMN     "gstRate" DECIMAL(5,2),
ADD COLUMN     "includedServices" TEXT,
ADD COLUMN     "invoiceTiming" TEXT,
ADD COLUMN     "labourTravel" TEXT,
ADD COLUMN     "noticeDays" INTEGER,
ADD COLUMN     "paymentDays" INTEGER,
ADD COLUMN     "renewalMethod" TEXT,
ADD COLUMN     "renewalNotes" TEXT,
ADD COLUMN     "renewalOwnerId" TEXT,
ADD COLUMN     "roster" TEXT,
ADD COLUMN     "serviceTimeZone" TEXT,
ADD COLUMN     "shiftsPerDay" INTEGER,
ADD COLUMN     "slaExceptions" TEXT,
ADD COLUMN     "spareParts" TEXT,
ADD COLUMN     "supportHours" TEXT,
ADD COLUMN     "ticketIntake" TEXT,
ADD COLUMN     "uptimeTarget" DECIMAL(5,2),
ADD COLUMN     "visitChecklist" TEXT,
ADD COLUMN     "visitFrequency" TEXT,
ADD COLUMN     "visitPerSite" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "visitTeam" TEXT;

-- AlterTable
ALTER TABLE "ServiceContractSite" ADD COLUMN     "address" TEXT,
ADD COLUMN     "contact" TEXT;

-- AlterTable
ALTER TABLE "Sla" ADD COLUMN     "ownerContractId" TEXT;

-- CreateTable
CREATE TABLE "ServiceContractTarget" (
    "contractId" TEXT NOT NULL,
    "priorityId" TEXT NOT NULL,
    "responseMinutes" INTEGER NOT NULL,
    "onsiteMinutes" INTEGER,
    "resolutionMinutes" INTEGER NOT NULL,
    "slaId" TEXT,

    CONSTRAINT "ServiceContractTarget_pkey" PRIMARY KEY ("contractId","priorityId")
);

-- CreateTable
CREATE TABLE "ServiceContractAsset" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "siteId" TEXT,
    "system" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "serials" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ServiceContractAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ServiceContractTarget_slaId_key" ON "ServiceContractTarget"("slaId");

-- CreateIndex
CREATE INDEX "ServiceContractTarget_priorityId_idx" ON "ServiceContractTarget"("priorityId");

-- CreateIndex
CREATE INDEX "ServiceContractAsset_contractId_sortOrder_idx" ON "ServiceContractAsset"("contractId", "sortOrder");

-- CreateIndex
CREATE INDEX "ServiceContractAsset_siteId_idx" ON "ServiceContractAsset"("siteId");

-- CreateIndex
CREATE INDEX "Sla_ownerContractId_idx" ON "Sla"("ownerContractId");

-- AddForeignKey
ALTER TABLE "ServiceContract" ADD CONSTRAINT "ServiceContract_renewalOwnerId_fkey" FOREIGN KEY ("renewalOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractTarget" ADD CONSTRAINT "ServiceContractTarget_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ServiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractTarget" ADD CONSTRAINT "ServiceContractTarget_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractTarget" ADD CONSTRAINT "ServiceContractTarget_slaId_fkey" FOREIGN KEY ("slaId") REFERENCES "Sla"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractAsset" ADD CONSTRAINT "ServiceContractAsset_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ServiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractAsset" ADD CONSTRAINT "ServiceContractAsset_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sla" ADD CONSTRAINT "Sla_ownerContractId_fkey" FOREIGN KEY ("ownerContractId") REFERENCES "ServiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;
