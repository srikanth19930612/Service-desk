-- Phase 500: portal home pages shared with customers too.
-- AlterTable
ALTER TABLE "PortalPage" ADD COLUMN     "customerIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
