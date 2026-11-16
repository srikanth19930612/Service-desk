-- Phase 202: a release stage's own schedule (Development to Review), as the reference has it.
-- A new table; no rows change.

-- CreateTable
CREATE TABLE "ReleaseStageSchedule" (
    "id" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "scheduledStart" TIMESTAMP(3),
    "scheduledEnd" TIMESTAMP(3),
    "actualStart" TIMESTAMP(3),
    "actualEnd" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseStageSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseStageSchedule_releaseId_stage_key" ON "ReleaseStageSchedule"("releaseId", "stage");

-- AddForeignKey
ALTER TABLE "ReleaseStageSchedule" ADD CONSTRAINT "ReleaseStageSchedule_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;
