-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "cancelRequestReason" TEXT,
ADD COLUMN     "cancelRequestedAt" TIMESTAMP(3),
ADD COLUMN     "cancelRequestedById" TEXT,
ADD COLUMN     "groupSince" TIMESTAMP(3),
ADD COLUMN     "unpickedNotifiedFor" TEXT;

-- AlterTable
ALTER TABLE "TechnicianGroup" ADD COLUMN     "notifyNew" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyNewIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "notifyUnpicked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyUnpickedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "notifyUpdated" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyUpdatedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "unpickedAfterMinutes" INTEGER NOT NULL DEFAULT 60;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_cancelRequestedById_fkey" FOREIGN KEY ("cancelRequestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Requests already in a group count from when they were raised (the best date there is).
UPDATE "Request" SET "groupSince" = "createdAt" WHERE "groupId" IS NOT NULL;
