-- Phase 33: request associations (releases, contracts), new Setup lookups (downtime types,
-- manufacturers, software categories) and additional fields on tasks and licences.

-- AlterEnum
ALTER TYPE "RecordFieldModule" ADD VALUE 'TASK';
ALTER TYPE "RecordFieldModule" ADD VALUE 'LICENSE';

-- Software: the old "category" (licensed / freeware / prohibited) is the type, as the
-- reference calls it; "category" becomes a lookup (office suite, database, ...).
ALTER TYPE "SoftwareCategory" RENAME TO "SoftwareType";
ALTER TABLE "Software" RENAME COLUMN "category" TO "type";

-- CreateTable
CREATE TABLE "RequestRelease" (
    "requestId" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestRelease_pkey" PRIMARY KEY ("requestId","releaseId")
);

-- CreateTable
CREATE TABLE "RequestContract" (
    "requestId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestContract_pkey" PRIMARY KEY ("requestId","contractId")
);

-- CreateTable
CREATE TABLE "DowntimeType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DowntimeType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Manufacturer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Manufacturer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoftwareCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SoftwareCategory_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Change" ADD COLUMN     "downtimeTypeId" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "manufacturerId" TEXT;

-- AlterTable
ALTER TABLE "Software" ADD COLUMN     "categoryId" TEXT,
ADD COLUMN     "manufacturerId" TEXT;

-- AlterTable
ALTER TABLE "SoftwareLicense" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "RequestTask" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- The manufacturer names typed on products and software titles become lookup rows.
INSERT INTO "Manufacturer" ("id", "name", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, s."m", true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT btrim("manufacturer") AS "m" FROM "Product" WHERE nullif(btrim("manufacturer"), '') IS NOT NULL
    UNION
    SELECT DISTINCT btrim("manufacturer") FROM "Software" WHERE nullif(btrim("manufacturer"), '') IS NOT NULL
) s;
UPDATE "Product" p SET "manufacturerId" = m."id" FROM "Manufacturer" m WHERE btrim(p."manufacturer") = m."name";
UPDATE "Software" sw SET "manufacturerId" = m."id" FROM "Manufacturer" m WHERE btrim(sw."manufacturer") = m."name";

-- AlterTable
ALTER TABLE "Product" DROP COLUMN "manufacturer";

-- AlterTable
ALTER TABLE "Software" DROP COLUMN "manufacturer";

-- CreateIndex
CREATE INDEX "RequestRelease_releaseId_idx" ON "RequestRelease"("releaseId");

-- CreateIndex
CREATE INDEX "RequestContract_contractId_idx" ON "RequestContract"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "DowntimeType_name_key" ON "DowntimeType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Manufacturer_name_key" ON "Manufacturer"("name");

-- CreateIndex
CREATE UNIQUE INDEX "SoftwareCategory_name_key" ON "SoftwareCategory"("name");

-- AddForeignKey
ALTER TABLE "RequestRelease" ADD CONSTRAINT "RequestRelease_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestRelease" ADD CONSTRAINT "RequestRelease_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestContract" ADD CONSTRAINT "RequestContract_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestContract" ADD CONSTRAINT "RequestContract_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_downtimeTypeId_fkey" FOREIGN KEY ("downtimeTypeId") REFERENCES "DowntimeType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Software" ADD CONSTRAINT "Software_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Software" ADD CONSTRAINT "Software_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "SoftwareCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
