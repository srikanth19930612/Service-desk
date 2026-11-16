-- Phase 205: a change stage's own schedule (UAT, and the Release stage's actual dates) and the
-- Review stage's Next review on, for changes and releases, as the reference has them. A new table
-- and two empty columns; no rows change.

-- AlterTable
ALTER TABLE "Change" ADD COLUMN     "nextReviewAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Release" ADD COLUMN     "nextReviewAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ChangeStageSchedule" (
    "id" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "scheduledStart" TIMESTAMP(3),
    "scheduledEnd" TIMESTAMP(3),
    "actualStart" TIMESTAMP(3),
    "actualEnd" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeStageSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChangeStageSchedule_changeId_stage_key" ON "ChangeStageSchedule"("changeId", "stage");

-- AddForeignKey
ALTER TABLE "ChangeStageSchedule" ADD CONSTRAINT "ChangeStageSchedule_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;
