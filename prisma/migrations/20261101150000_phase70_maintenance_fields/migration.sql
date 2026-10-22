-- AlterTable
ALTER TABLE "MaintenanceSchedule" ADD COLUMN     "assetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "attachments" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "impactDetails" TEXT,
ADD COLUMN     "resolution" TEXT;

