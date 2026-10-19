-- Phase 35: licence types, services on purchase orders, linked changes, sub releases, release-problem
-- links, loanable assets, leave types, announcement banners, request maintenance fields.

-- CreateEnum
CREATE TYPE "LicenseTrackBy" AS ENUM ('COMPUTER', 'USER', 'CAL');

-- CreateEnum
CREATE TYPE "LicenseInstallations" AS ENUM ('SINGLE', 'VOLUME', 'UNLIMITED', 'OEM');

-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "isBanner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "priorityId" TEXT,
ADD COLUMN     "viewCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "isLoanable" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MaintenanceSchedule" ADD COLUMN     "emailsToNotify" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "requestFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "PurchaseLine" ADD COLUMN     "serviceId" TEXT;

-- AlterTable
ALTER TABLE "Release" ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "SoftwareLicense" ADD COLUMN     "licenseTypeId" TEXT;

-- AlterTable
ALTER TABLE "UnavailabilityType" ADD COLUMN     "isLeave" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "SoftwareLicenseType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manufacturerId" TEXT,
    "trackBy" "LicenseTrackBy" NOT NULL DEFAULT 'COMPUTER',
    "installations" "LicenseInstallations" NOT NULL DEFAULT 'SINGLE',
    "isPerpetual" BOOLEAN NOT NULL DEFAULT false,
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SoftwareLicenseType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "partNumber" TEXT,
    "serviceTypeId" TEXT,
    "glCodeId" TEXT,
    "cost" DECIMAL(12,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeLink" (
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeLink_pkey" PRIMARY KEY ("fromId","toId")
);

-- CreateTable
CREATE TABLE "ReleaseProblemLink" (
    "releaseId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'INITIATED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseProblemLink_pkey" PRIMARY KEY ("releaseId","problemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "SoftwareLicenseType_name_manufacturerId_key" ON "SoftwareLicenseType"("name", "manufacturerId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceType_name_key" ON "ServiceType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Service_name_key" ON "Service"("name");

-- CreateIndex
CREATE INDEX "ChangeLink_toId_idx" ON "ChangeLink"("toId");

-- CreateIndex
CREATE INDEX "ReleaseProblemLink_problemId_idx" ON "ReleaseProblemLink"("problemId");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Release"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_licenseTypeId_fkey" FOREIGN KEY ("licenseTypeId") REFERENCES "SoftwareLicenseType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareLicenseType" ADD CONSTRAINT "SoftwareLicenseType_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_serviceTypeId_fkey" FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_glCodeId_fkey" FOREIGN KEY ("glCodeId") REFERENCES "GlCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeLink" ADD CONSTRAINT "ChangeLink_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeLink" ADD CONSTRAINT "ChangeLink_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseProblemLink" ADD CONSTRAINT "ReleaseProblemLink_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseProblemLink" ADD CONSTRAINT "ReleaseProblemLink_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The ten licence types the reference starts with (no manufacturer: they apply to every title).
INSERT INTO "SoftwareLicenseType" ("id", "name", "trackBy", "installations", "isPerpetual", "isFree", "isActive", "sortOrder", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'Individual', 'COMPUTER', 'SINGLE', false, false, true, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Volume', 'COMPUTER', 'VOLUME', false, false, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Enterprise (Perpetual)', 'COMPUTER', 'UNLIMITED', true, false, true, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Enterprise Subscription', 'COMPUTER', 'UNLIMITED', false, false, true, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'OEM', 'COMPUTER', 'OEM', false, false, true, 4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Client Access License', 'CAL', 'VOLUME', false, false, true, 5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Concurrent License', 'USER', 'SINGLE', false, false, true, 6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Node Locked', 'COMPUTER', 'SINGLE', false, false, true, 7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Named User License', 'USER', 'SINGLE', false, false, true, 8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Trial License', 'COMPUTER', 'VOLUME', false, true, true, 9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- The service types the reference starts with.
INSERT INTO "ServiceType" ("id", "name", "isActive", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'Annual maintenance service', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Infrastructure', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Labour', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Training / consultancy', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Others', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
