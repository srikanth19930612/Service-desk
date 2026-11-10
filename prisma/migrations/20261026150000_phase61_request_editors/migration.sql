-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "editorId" TEXT,
ADD COLUMN     "editorUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "editorWaitingSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "RequestTemplate" ADD COLUMN     "editorField" TEXT NOT NULL DEFAULT 'off';

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_editorId_fkey" FOREIGN KEY ("editorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

