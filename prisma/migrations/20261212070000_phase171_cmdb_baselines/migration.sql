-- Phase 171: CMDB baseline configurations, baselines and the CIs each captured.
-- CreateEnum
CREATE TYPE "BaselineKind" AS ENUM ('CONFIGURATION', 'BUSINESS_VIEW');

-- CreateTable
CREATE TABLE "BaselineConfiguration" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "BaselineKind" NOT NULL DEFAULT 'CONFIGURATION',
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "businessViewId" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BaselineConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Baseline" (
    "id" TEXT NOT NULL,
    "configurationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Baseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BaselineCi" (
    "id" TEXT NOT NULL,
    "baselineId" TEXT NOT NULL,
    "ciId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "typeName" TEXT NOT NULL,
    "fields" JSONB NOT NULL DEFAULT '[]',
    "relationships" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "BaselineCi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BaselineConfiguration_name_key" ON "BaselineConfiguration"("name");

-- CreateIndex
CREATE INDEX "BaselineConfiguration_businessViewId_idx" ON "BaselineConfiguration"("businessViewId");

-- CreateIndex
CREATE UNIQUE INDEX "Baseline_configurationId_version_key" ON "Baseline"("configurationId", "version");

-- CreateIndex
CREATE INDEX "BaselineCi_ciId_idx" ON "BaselineCi"("ciId");

-- CreateIndex
CREATE UNIQUE INDEX "BaselineCi_baselineId_ciId_key" ON "BaselineCi"("baselineId", "ciId");

-- AddForeignKey
ALTER TABLE "BaselineConfiguration" ADD CONSTRAINT "BaselineConfiguration_businessViewId_fkey" FOREIGN KEY ("businessViewId") REFERENCES "BusinessView"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineConfiguration" ADD CONSTRAINT "BaselineConfiguration_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineConfiguration" ADD CONSTRAINT "BaselineConfiguration_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Baseline" ADD CONSTRAINT "Baseline_configurationId_fkey" FOREIGN KEY ("configurationId") REFERENCES "BaselineConfiguration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Baseline" ADD CONSTRAINT "Baseline_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineCi" ADD CONSTRAINT "BaselineCi_baselineId_fkey" FOREIGN KEY ("baselineId") REFERENCES "Baseline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaselineCi" ADD CONSTRAINT "BaselineCi_ciId_fkey" FOREIGN KEY ("ciId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

