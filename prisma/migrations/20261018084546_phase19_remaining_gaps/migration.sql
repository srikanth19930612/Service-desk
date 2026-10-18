-- AlterEnum
ALTER TYPE "MaintenanceKind" ADD VALUE 'TASK';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RecordFieldModule" ADD VALUE 'PROJECT';
ALTER TYPE "RecordFieldModule" ADD VALUE 'CONTRACT';
ALTER TYPE "RecordFieldModule" ADD VALUE 'PURCHASE';
ALTER TYPE "RecordFieldModule" ADD VALUE 'SOLUTION';

-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "typeId" TEXT;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Reminder" ADD COLUMN     "problemId" TEXT;

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "awaitingSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Solution" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "uiFontSize" TEXT;

-- CreateTable
CREATE TABLE "AnnouncementType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnouncementType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolutionTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL DEFAULT '',
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topicId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolutionTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnnouncementType_name_key" ON "AnnouncementType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "SolutionTemplate_name_key" ON "SolutionTemplate"("name");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "AnnouncementType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionTemplate" ADD CONSTRAINT "SolutionTemplate_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "SolutionTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
