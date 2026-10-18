-- AlterTable
ALTER TABLE "Solution" ADD COLUMN     "sharedGroupIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
