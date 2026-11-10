-- CreateEnum
CREATE TYPE "LicenseRenewal" AS ENUM ('MONTHLY', 'QUARTERLY', 'BIANNUAL', 'ANNUAL', 'CUSTOM');

-- AlterTable
ALTER TABLE "SoftwareLicense" ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "isOrganization" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "renewalType" "LicenseRenewal",
ADD COLUMN     "siteId" TEXT;

-- CreateTable
CREATE TABLE "LicenseDowngrade" (
    "id" TEXT NOT NULL,
    "licenseId" TEXT NOT NULL,
    "softwareId" TEXT NOT NULL,
    "licenseKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LicenseDowngrade_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LicenseDowngrade_softwareId_idx" ON "LicenseDowngrade"("softwareId");

-- CreateIndex
CREATE UNIQUE INDEX "LicenseDowngrade_licenseId_softwareId_key" ON "LicenseDowngrade"("licenseId", "softwareId");

-- AddForeignKey
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseDowngrade" ADD CONSTRAINT "LicenseDowngrade_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "SoftwareLicense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseDowngrade" ADD CONSTRAINT "LicenseDowngrade_softwareId_fkey" FOREIGN KEY ("softwareId") REFERENCES "Software"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An organisation licence is not tied to a site.
ALTER TABLE "SoftwareLicense" ADD CONSTRAINT "SoftwareLicense_org_no_site" CHECK (NOT "isOrganization" OR "siteId" IS NULL);
