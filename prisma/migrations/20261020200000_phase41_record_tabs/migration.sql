-- Phase 41: reminders and announcements on problems, changes and releases.
-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "changeId" TEXT,
ADD COLUMN     "problemId" TEXT,
ADD COLUMN     "releaseId" TEXT;

-- AlterTable
ALTER TABLE "Reminder" ADD COLUMN     "changeId" TEXT,
ADD COLUMN     "releaseId" TEXT;

-- CreateIndex
CREATE INDEX "Announcement_problemId_idx" ON "Announcement"("problemId");

-- CreateIndex
CREATE INDEX "Announcement_changeId_idx" ON "Announcement"("changeId");

-- CreateIndex
CREATE INDEX "Announcement_releaseId_idx" ON "Announcement"("releaseId");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

