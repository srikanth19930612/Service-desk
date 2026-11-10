-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "folderId" TEXT;

-- CreateTable
CREATE TABLE "ReportFolder" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportFolder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportFolder_ownerId_name_key" ON "ReportFolder"("ownerId", "name");

-- CreateIndex
CREATE INDEX "Report_folderId_idx" ON "Report"("folderId");

-- CreateIndex
CREATE INDEX "TimeEntry_technicianId_loggedAt_idx" ON "TimeEntry"("technicianId", "loggedAt");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "ReportFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportFolder" ADD CONSTRAINT "ReportFolder_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
