-- AlterTable
ALTER TABLE "Change" ADD COLUMN     "approverId" TEXT;

-- AlterTable
ALTER TABLE "Consumable" ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "trackBatches" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "autoRenew" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailsToNotify" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "prolongationMonths" INTEGER,
ADD COLUMN     "requestBeforeDays" INTEGER,
ADD COLUMN     "requestedForEnd" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "percentComplete" INTEGER,
ADD COLUMN     "projectedEnd" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PurchaseLine" ADD COLUMN     "costCenterId" TEXT,
ADD COLUMN     "glCodeId" TEXT;

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "currency" TEXT,
ADD COLUMN     "ownerId" TEXT;

-- AlterTable
ALTER TABLE "Release" ADD COLUMN     "categoryId" TEXT,
ADD COLUMN     "impactId" TEXT,
ADD COLUMN     "itemId" TEXT,
ADD COLUMN     "reasonId" TEXT,
ADD COLUMN     "subCategoryId" TEXT,
ADD COLUMN     "typeId" TEXT,
ADD COLUMN     "urgencyId" TEXT;

-- AlterTable
ALTER TABLE "SoftwareLicense" ADD COLUMN     "contractId" TEXT;

-- AlterTable
ALTER TABLE "Solution" ADD COLUMN     "internalComments" TEXT,
ADD COLUMN     "userGroupIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "description" TEXT,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "isVip" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastName" TEXT,
ADD COLUMN     "seesReporteeRequests" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsEmail" TEXT;

-- CreateTable
CREATE TABLE "ProblemAsset" (
    "problemId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProblemAsset_pkey" PRIMARY KEY ("problemId","assetId")
);

-- CreateTable
CREATE TABLE "ChangeAsset" (
    "changeId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeAsset_pkey" PRIMARY KEY ("changeId","assetId")
);

-- CreateTable
CREATE TABLE "ReleaseAsset" (
    "releaseId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseAsset_pkey" PRIMARY KEY ("releaseId","assetId")
);

-- CreateTable
CREATE TABLE "ReleaseCi" (
    "releaseId" TEXT NOT NULL,
    "ciId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseCi_pkey" PRIMARY KEY ("releaseId","ciId")
);

-- CreateTable
CREATE TABLE "ReleaseType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsumableBatch" (
    "id" TEXT NOT NULL,
    "consumableId" TEXT NOT NULL,
    "lot" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsumableBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProblemAsset_assetId_idx" ON "ProblemAsset"("assetId");

-- CreateIndex
CREATE INDEX "ChangeAsset_assetId_idx" ON "ChangeAsset"("assetId");

-- CreateIndex
CREATE INDEX "ReleaseAsset_assetId_idx" ON "ReleaseAsset"("assetId");

-- CreateIndex
CREATE INDEX "ReleaseCi_ciId_idx" ON "ReleaseCi"("ciId");

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseType_name_key" ON "ReleaseType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ConsumableBatch_consumableId_lot_key" ON "ConsumableBatch"("consumableId", "lot");

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "ReleaseType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_impactId_fkey" FOREIGN KEY ("impactId") REFERENCES "Impact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_urgencyId_fkey" FOREIGN KEY ("urgencyId") REFERENCES "Urgency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "SubCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_reasonId_fkey" FOREIGN KEY ("reasonId") REFERENCES "ChangeReason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_costCenterId_fkey" FOREIGN KEY ("costCenterId") REFERENCES "CostCenter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_glCodeId_fkey" FOREIGN KEY ("glCodeId") REFERENCES "GlCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemAsset" ADD CONSTRAINT "ProblemAsset_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemAsset" ADD CONSTRAINT "ProblemAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeAsset" ADD CONSTRAINT "ChangeAsset_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeAsset" ADD CONSTRAINT "ChangeAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseAsset" ADD CONSTRAINT "ReleaseAsset_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseAsset" ADD CONSTRAINT "ReleaseAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseCi" ADD CONSTRAINT "ReleaseCi_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseCi" ADD CONSTRAINT "ReleaseCi_ciId_fkey" FOREIGN KEY ("ciId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsumableBatch" ADD CONSTRAINT "ConsumableBatch_consumableId_fkey" FOREIGN KEY ("consumableId") REFERENCES "Consumable"("id") ON DELETE CASCADE ON UPDATE CASCADE;
