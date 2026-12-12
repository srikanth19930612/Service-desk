-- AlterEnum
ALTER TYPE "ResponseKind" ADD VALUE 'CHAT';

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "chatMessageId" TEXT;

-- CreateIndex
CREATE INDEX "Attachment_chatMessageId_idx" ON "Attachment"("chatMessageId");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_chatMessageId_fkey" FOREIGN KEY ("chatMessageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

