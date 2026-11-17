-- Phase 203: the box a release file sits in (a stage's or a Planning section's), as the reference
-- has them. One empty column and its index; no rows change (every file stays in its record's own
-- Attachments).

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "slot" TEXT;

-- CreateIndex
CREATE INDEX "Attachment_releaseId_slot_idx" ON "Attachment"("releaseId", "slot");
