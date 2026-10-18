-- CreateEnum
CREATE TYPE "DepreciationMethod" AS ENUM ('STRAIGHT_LINE', 'DECLINING_BALANCE', 'SUM_OF_YEARS');

-- CreateEnum
CREATE TYPE "AssetGroupKind" AS ENUM ('STATIC', 'DYNAMIC');

-- CreateEnum
CREATE TYPE "AuditStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "AuditItemStatus" AS ENUM ('PENDING', 'FOUND', 'MISSING');

-- AlterEnum
ALTER TYPE "RecordFieldModule" ADD VALUE 'CI';

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "depreciationMethod" "DepreciationMethod" NOT NULL DEFAULT 'STRAIGHT_LINE';

-- AlterTable
ALTER TABLE "AssetGroup" ADD COLUMN     "criteria" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "kind" "AssetGroupKind" NOT NULL DEFAULT 'STATIC';

-- AlterTable
ALTER TABLE "Ci" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "RecordField" ADD COLUMN     "ciTypeId" TEXT;

-- CreateTable
CREATE TABLE "AssetAudit" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "siteId" TEXT,
    "groupId" TEXT,
    "status" "AuditStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdById" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetAuditItem" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "expectedSite" TEXT,
    "expectedPlace" TEXT,
    "status" "AuditItemStatus" NOT NULL DEFAULT 'PENDING',
    "foundAt" TIMESTAMP(3),
    "foundById" TEXT,
    "note" TEXT,

    CONSTRAINT "AssetAuditItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseApprovalLevel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "approverIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseApprovalLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseApproval" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "levelName" TEXT NOT NULL,
    "approverIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL,
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "comment" TEXT,

    CONSTRAINT "PurchaseApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssetAudit_status_idx" ON "AssetAudit"("status");

-- CreateIndex
CREATE INDEX "AssetAuditItem_auditId_status_idx" ON "AssetAuditItem"("auditId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AssetAuditItem_auditId_assetId_key" ON "AssetAuditItem"("auditId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseApprovalLevel_name_key" ON "PurchaseApprovalLevel"("name");

-- CreateIndex
CREATE INDEX "PurchaseApproval_orderId_sortOrder_idx" ON "PurchaseApproval"("orderId", "sortOrder");

-- AddForeignKey
ALTER TABLE "RecordField" ADD CONSTRAINT "RecordField_ciTypeId_fkey" FOREIGN KEY ("ciTypeId") REFERENCES "CiType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAudit" ADD CONSTRAINT "AssetAudit_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAudit" ADD CONSTRAINT "AssetAudit_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "AssetGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAudit" ADD CONSTRAINT "AssetAudit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAuditItem" ADD CONSTRAINT "AssetAuditItem_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "AssetAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAuditItem" ADD CONSTRAINT "AssetAuditItem_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAuditItem" ADD CONSTRAINT "AssetAuditItem_foundById_fkey" FOREIGN KEY ("foundById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseApproval" ADD CONSTRAINT "PurchaseApproval_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseApproval" ADD CONSTRAINT "PurchaseApproval_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
