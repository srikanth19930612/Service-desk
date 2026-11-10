-- AlterTable
ALTER TABLE "Approval" ADD COLUMN     "infoAnswer" TEXT,
ADD COLUMN     "infoAnsweredAt" TIMESTAMP(3),
ADD COLUMN     "infoQuestion" TEXT,
ADD COLUMN     "infoRequestedAt" TIMESTAMP(3),
ADD COLUMN     "infoRequestedById" TEXT;

-- AlterTable
ALTER TABLE "RequestComment" ADD COLUMN     "mentionIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_infoRequestedById_fkey" FOREIGN KEY ("infoRequestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

