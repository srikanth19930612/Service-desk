-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "requestId" TEXT;

-- AlterTable
ALTER TABLE "Reminder" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "emailAt" TIMESTAMP(3),
ADD COLUMN     "emailBefore" INTEGER,
ADD COLUMN     "emailedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Announcement_requestId_idx" ON "Announcement"("requestId");

-- CreateIndex
CREATE INDEX "Reminder_emailedAt_emailAt_idx" ON "Reminder"("emailedAt", "emailAt");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Reminders set before this phase kept emailing at their time: keep that ("At the time").
UPDATE "Reminder" SET "emailBefore" = 0, "emailAt" = "remindAt", "emailedAt" = "sentAt";
