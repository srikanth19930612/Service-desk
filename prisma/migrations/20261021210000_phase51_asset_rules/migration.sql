-- AlterTable
ALTER TABLE "AssetAcknowledgement" ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AssetLoan" ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "NotificationTemplate" ADD COLUMN     "leadAfter" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "repeatDays" INTEGER;

