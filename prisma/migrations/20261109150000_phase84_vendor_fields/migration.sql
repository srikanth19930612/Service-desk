-- AlterEnum
ALTER TYPE "RecordFieldModule" ADD VALUE 'VENDOR';

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

