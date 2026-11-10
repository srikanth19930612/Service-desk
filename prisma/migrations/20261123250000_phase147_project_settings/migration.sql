-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "actualCost" DECIMAL(14,2),
ADD COLUMN     "settings" JSONB NOT NULL DEFAULT '{}';
