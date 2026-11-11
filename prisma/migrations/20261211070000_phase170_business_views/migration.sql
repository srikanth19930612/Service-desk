-- Phase 170: business views, saved diagrams of the CIs around a base CI (CMDB > Business views).

-- CreateEnum
CREATE TYPE "BusinessViewLayout" AS ENUM ('FREE', 'LEFT_RIGHT', 'TOP_DOWN');

-- CreateTable
CREATE TABLE "BusinessView" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseCiId" TEXT NOT NULL,
    "layout" "BusinessViewLayout" NOT NULL DEFAULT 'FREE',
    "expanded" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "positions" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessView_name_key" ON "BusinessView"("name");

-- CreateIndex
CREATE INDEX "BusinessView_baseCiId_idx" ON "BusinessView"("baseCiId");

-- AddForeignKey
ALTER TABLE "BusinessView" ADD CONSTRAINT "BusinessView_baseCiId_fkey" FOREIGN KEY ("baseCiId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessView" ADD CONSTRAINT "BusinessView_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessView" ADD CONSTRAINT "BusinessView_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

