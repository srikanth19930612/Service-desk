-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "endRemindedFor" TIMESTAMP(3),
ADD COLUMN     "notifyBeforeEndMinutes" INTEGER;

-- AlterTable
ALTER TABLE "ProjectTask" ADD COLUMN     "endRemindedFor" TIMESTAMP(3),
ADD COLUMN     "notifyBeforeEndMinutes" INTEGER;

-- AlterTable
ALTER TABLE "RequestTask" ADD COLUMN     "endRemindedFor" TIMESTAMP(3),
ADD COLUMN     "notifyBeforeEndMinutes" INTEGER;

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN     "endRemindedFor" TIMESTAMP(3),
ADD COLUMN     "notifyBeforeEndMinutes" INTEGER;

-- CreateTable
CREATE TABLE "TaskTimer" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskTimer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskTimer_kind_taskId_userId_key" ON "TaskTimer"("kind", "taskId", "userId");

-- AddForeignKey
ALTER TABLE "TaskTimer" ADD CONSTRAINT "TaskTimer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

