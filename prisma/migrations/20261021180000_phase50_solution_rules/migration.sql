-- AlterTable
ALTER TABLE "NotificationTemplate" ADD COLUMN     "leadDays" INTEGER;

-- AlterTable
ALTER TABLE "Solution" ADD COLUMN     "expiredFor" TIMESTAMP(3),
ADD COLUMN     "expirySoonFor" TIMESTAMP(3),
ADD COLUMN     "reviewDueFor" TIMESTAMP(3),
ADD COLUMN     "reviewSoonFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SolutionTopic" ADD COLUMN     "ownerId" TEXT;

-- AddForeignKey
ALTER TABLE "SolutionTopic" ADD CONSTRAINT "SolutionTopic_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

