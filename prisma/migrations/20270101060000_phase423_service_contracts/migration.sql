-- Phase 423: service contracts held with customers, the sites and SLAs they name, their planned
-- visits, and the contract a request falls under. Adds only; nothing existing is changed.
-- CreateEnum
CREATE TYPE "ServiceContractKind" AS ENUM ('AMC', 'CMC', 'OM', 'WARRANTY', 'OTHER');

-- CreateEnum
CREATE TYPE "ServiceBilling" AS ENUM ('ONE_TIME', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY');

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "serviceContractId" TEXT;

-- CreateTable
CREATE TABLE "ServiceContract" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ServiceContractKind" NOT NULL DEFAULT 'AMC',
    "customerRef" TEXT,
    "customerId" TEXT NOT NULL,
    "description" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "value" DECIMAL(14,2),
    "billing" "ServiceBilling",
    "visitsPerYear" INTEGER NOT NULL DEFAULT 0,
    "allSites" BOOLEAN NOT NULL DEFAULT true,
    "ownerId" TEXT,
    "notifyDaysBefore" INTEGER NOT NULL DEFAULT 60,
    "remindedForEnd" TIMESTAMP(3),
    "renewedFromId" TEXT,
    "canceledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceContractSite" (
    "contractId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,

    CONSTRAINT "ServiceContractSite_pkey" PRIMARY KEY ("contractId","siteId")
);

-- CreateTable
CREATE TABLE "ServiceContractSla" (
    "contractId" TEXT NOT NULL,
    "slaId" TEXT NOT NULL,

    CONSTRAINT "ServiceContractSla_pkey" PRIMARY KEY ("contractId","slaId")
);

-- CreateTable
CREATE TABLE "ServiceVisit" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "siteId" TEXT,
    "plannedFor" TIMESTAMP(3) NOT NULL,
    "doneOn" TIMESTAMP(3),
    "doneById" TEXT,
    "note" TEXT,
    "requestId" TEXT,
    "remindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ServiceContract_number_key" ON "ServiceContract"("number");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceContract_renewedFromId_key" ON "ServiceContract"("renewedFromId");

-- CreateIndex
CREATE INDEX "ServiceContract_customerId_endDate_idx" ON "ServiceContract"("customerId", "endDate");

-- CreateIndex
CREATE INDEX "ServiceContract_endDate_idx" ON "ServiceContract"("endDate");

-- CreateIndex
CREATE INDEX "ServiceContractSite_siteId_idx" ON "ServiceContractSite"("siteId");

-- CreateIndex
CREATE INDEX "ServiceContractSla_slaId_idx" ON "ServiceContractSla"("slaId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceVisit_requestId_key" ON "ServiceVisit"("requestId");

-- CreateIndex
CREATE INDEX "ServiceVisit_contractId_plannedFor_idx" ON "ServiceVisit"("contractId", "plannedFor");

-- CreateIndex
CREATE INDEX "ServiceVisit_plannedFor_idx" ON "ServiceVisit"("plannedFor");

-- CreateIndex
CREATE INDEX "Request_serviceContractId_idx" ON "Request"("serviceContractId");

-- AddForeignKey
ALTER TABLE "ServiceContract" ADD CONSTRAINT "ServiceContract_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContract" ADD CONSTRAINT "ServiceContract_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContract" ADD CONSTRAINT "ServiceContract_renewedFromId_fkey" FOREIGN KEY ("renewedFromId") REFERENCES "ServiceContract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractSite" ADD CONSTRAINT "ServiceContractSite_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ServiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractSite" ADD CONSTRAINT "ServiceContractSite_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractSla" ADD CONSTRAINT "ServiceContractSla_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ServiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceContractSla" ADD CONSTRAINT "ServiceContractSla_slaId_fkey" FOREIGN KEY ("slaId") REFERENCES "Sla"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceVisit" ADD CONSTRAINT "ServiceVisit_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ServiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceVisit" ADD CONSTRAINT "ServiceVisit_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceVisit" ADD CONSTRAINT "ServiceVisit_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceVisit" ADD CONSTRAINT "ServiceVisit_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_serviceContractId_fkey" FOREIGN KEY ("serviceContractId") REFERENCES "ServiceContract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Contract numbers (SC-1, SC-2, ...).
CREATE SEQUENCE IF NOT EXISTS "service_contract_number_seq" START 1;
