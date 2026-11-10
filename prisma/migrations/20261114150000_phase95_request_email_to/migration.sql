-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "emailCc" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "emailTo" TEXT[] DEFAULT ARRAY[]::TEXT[];

