-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "attachments" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "bccAddresses" TEXT[] DEFAULT ARRAY[]::TEXT[];

