-- CreateEnum
CREATE TYPE "ProductKind" AS ENUM ('IT', 'NON_IT', 'COMPONENT');

-- CreateEnum
CREATE TYPE "AckStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SoftwareCategory" AS ENUM ('LICENSED', 'FREEWARE', 'PROHIBITED');

-- CreateEnum
CREATE TYPE "LicenseType" AS ENUM ('PER_SEAT', 'VOLUME', 'SITE', 'SUBSCRIPTION');

-- CreateEnum
CREATE TYPE "CiStatus" AS ENUM ('PLANNED', 'ACTIVE', 'MAINTENANCE', 'RETIRED');

-- CreateTable
CREATE TABLE "ProductType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "ProductKind" NOT NULL DEFAULT 'IT',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "productTypeId" TEXT NOT NULL,
    "manufacturer" TEXT,
    "partNumber" TEXT,
    "cost" DECIMAL(12,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetState" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "serialNumber" TEXT,
    "productId" TEXT NOT NULL,
    "stateId" TEXT NOT NULL,
    "siteId" TEXT,
    "location" TEXT,
    "departmentId" TEXT,
    "userId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "parentId" TEXT,
    "vendorId" TEXT,
    "purchaseDate" TIMESTAMP(3),
    "purchaseCost" DECIMAL(12,2),
    "usefulLifeMonths" INTEGER,
    "salvageValue" DECIMAL(12,2),
    "warrantyExpiry" TIMESTAMP(3),
    "hostname" TEXT,
    "ipAddress" TEXT,
    "macAddress" TEXT,
    "notes" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetLoan" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "loanedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "returnedAt" TIMESTAMP(3),
    "notes" TEXT,
    "loanedById" TEXT,

    CONSTRAINT "AssetLoan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetAcknowledgement" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "AckStatus" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "AssetAcknowledgement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Software" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manufacturer" TEXT,
    "category" "SoftwareCategory" NOT NULL DEFAULT 'LICENSED',
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Software_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoftwareLicense" (
    "id" TEXT NOT NULL,
    "softwareId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "licenseType" "LicenseType" NOT NULL DEFAULT 'PER_SEAT',
    "seats" INTEGER,
    "licenseKey" TEXT,
    "purchaseDate" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "cost" DECIMAL(12,2),
    "vendorId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SoftwareLicense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LicenseAllocation" (
    "id" TEXT NOT NULL,
    "licenseId" TEXT NOT NULL,
    "assetId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LicenseAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoftwareInstallation" (
    "id" TEXT NOT NULL,
    "softwareId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "version" TEXT,
    "installedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SoftwareInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CiType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parentId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CiType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelationshipType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inverseName" TEXT NOT NULL,
    "description" TEXT,
    "impactsSource" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RelationshipType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ci" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ciTypeId" TEXT NOT NULL,
    "status" "CiStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "assetId" TEXT,
    "ownerId" TEXT,
    "siteId" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ci_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CiRelationship" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CiRelationship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestAsset" (
    "requestId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestAsset_pkey" PRIMARY KEY ("requestId","assetId")
);

-- CreateTable
CREATE TABLE "ProblemCi" (
    "problemId" TEXT NOT NULL,
    "ciId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProblemCi_pkey" PRIMARY KEY ("problemId","ciId")
);

-- CreateTable
CREATE TABLE "ChangeCi" (
    "changeId" TEXT NOT NULL,
    "ciId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeCi_pkey" PRIMARY KEY ("changeId","ciId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductType_name_key" ON "ProductType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_name_key" ON "Vendor"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Product_name_key" ON "Product"("name");

-- CreateIndex
CREATE UNIQUE INDEX "AssetState_name_key" ON "AssetState"("name");

-- CreateIndex
CREATE UNIQUE INDEX "AssetState_systemKey_key" ON "AssetState"("systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_tag_key" ON "Asset"("tag");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_serialNumber_key" ON "Asset"("serialNumber");

-- CreateIndex
CREATE INDEX "Asset_userId_idx" ON "Asset"("userId");

-- CreateIndex
CREATE INDEX "Asset_stateId_idx" ON "Asset"("stateId");

-- CreateIndex
CREATE INDEX "Asset_siteId_idx" ON "Asset"("siteId");

-- CreateIndex
CREATE INDEX "Asset_parentId_idx" ON "Asset"("parentId");

-- CreateIndex
CREATE INDEX "Asset_isDeleted_createdAt_idx" ON "Asset"("isDeleted", "createdAt");

-- CreateIndex
CREATE INDEX "AssetLoan_assetId_returnedAt_idx" ON "AssetLoan"("assetId", "returnedAt");

-- CreateIndex
CREATE INDEX "AssetLoan_dueAt_returnedAt_idx" ON "AssetLoan"("dueAt", "returnedAt");

-- CreateIndex
CREATE INDEX "AssetAcknowledgement_userId_status_idx" ON "AssetAcknowledgement"("userId", "status");

-- CreateIndex
CREATE INDEX "AssetAcknowledgement_assetId_idx" ON "AssetAcknowledgement"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "Software_name_key" ON "Software"("name");

-- CreateIndex
CREATE INDEX "SoftwareLicense_softwareId_idx" ON "SoftwareLicense"("softwareId");

-- CreateIndex
CREATE INDEX "SoftwareLicense_expiresAt_idx" ON "SoftwareLicense"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "LicenseAllocation_licenseId_assetId_key" ON "LicenseAllocation"("licenseId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "LicenseAllocation_licenseId_userId_key" ON "LicenseAllocation"("licenseId", "userId");

-- CreateIndex
CREATE INDEX "SoftwareInstallation_assetId_idx" ON "SoftwareInstallation"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "SoftwareInstallation_softwareId_assetId_key" ON "SoftwareInstallation"("softwareId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "CiType_name_key" ON "CiType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "RelationshipType_name_key" ON "RelationshipType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Ci_assetId_key" ON "Ci"("assetId");

-- CreateIndex
CREATE INDEX "Ci_ciTypeId_idx" ON "Ci"("ciTypeId");

-- CreateIndex
CREATE INDEX "Ci_isDeleted_name_idx" ON "Ci"("isDeleted", "name");

-- CreateIndex
CREATE INDEX "CiRelationship_toId_idx" ON "CiRelationship"("toId");

-- CreateIndex
CREATE UNIQUE INDEX "CiRelationship_fromId_toId_typeId_key" ON "CiRelationship"("fromId", "toId", "typeId");

-- CreateIndex
CREATE INDEX "RequestAsset_assetId_idx" ON "RequestAsset"("assetId");

-- CreateIndex
CREATE INDEX "ProblemCi_ciId_idx" ON "ProblemCi"("ciId");

-- CreateIndex
CREATE INDEX "ChangeCi_ciId_idx" ON "ChangeCi"("ciId");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_productTypeId_fkey" FOREIGN KEY ("productTypeId") REFERENCES "ProductType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "AssetState"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetLoan" ADD CONSTRAINT "AssetLoan_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetLoan" ADD CONSTRAINT "AssetLoan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAcknowledgement" ADD CONSTRAINT "AssetAcknowledgement_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAcknowledgement" ADD CONSTRAINT "AssetAcknowledgement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_softwareId_fkey" FOREIGN KEY ("softwareId") REFERENCES "Software"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseAllocation" ADD CONSTRAINT "LicenseAllocation_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "SoftwareLicense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseAllocation" ADD CONSTRAINT "LicenseAllocation_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseAllocation" ADD CONSTRAINT "LicenseAllocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareInstallation" ADD CONSTRAINT "SoftwareInstallation_softwareId_fkey" FOREIGN KEY ("softwareId") REFERENCES "Software"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareInstallation" ADD CONSTRAINT "SoftwareInstallation_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiType" ADD CONSTRAINT "CiType_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CiType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ci" ADD CONSTRAINT "Ci_ciTypeId_fkey" FOREIGN KEY ("ciTypeId") REFERENCES "CiType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ci" ADD CONSTRAINT "Ci_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ci" ADD CONSTRAINT "Ci_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ci" ADD CONSTRAINT "Ci_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiRelationship" ADD CONSTRAINT "CiRelationship_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiRelationship" ADD CONSTRAINT "CiRelationship_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiRelationship" ADD CONSTRAINT "CiRelationship_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "RelationshipType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestAsset" ADD CONSTRAINT "RequestAsset_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestAsset" ADD CONSTRAINT "RequestAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemCi" ADD CONSTRAINT "ProblemCi_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemCi" ADD CONSTRAINT "ProblemCi_ciId_fkey" FOREIGN KEY ("ciId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeCi" ADD CONSTRAINT "ChangeCi_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeCi" ADD CONSTRAINT "ChangeCi_ciId_fkey" FOREIGN KEY ("ciId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Asset tags (AST-n) when none is given.
CREATE SEQUENCE IF NOT EXISTS "asset_tag_seq" START 1;

-- A licence seat goes to an asset or a person, never both or neither.
ALTER TABLE "LicenseAllocation" ADD CONSTRAINT "LicenseAllocation_one_target" CHECK (num_nonnulls("assetId", "userId") = 1);

-- A CI cannot relate to itself; licences cannot have negative seats.
ALTER TABLE "CiRelationship" ADD CONSTRAINT "CiRelationship_no_self" CHECK ("fromId" <> "toId");
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_seats_positive" CHECK ("seats" IS NULL OR "seats" >= 0);
