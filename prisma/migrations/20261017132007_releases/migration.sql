-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN     "releaseId" TEXT;

-- AlterTable
ALTER TABLE "WorkNote" ADD COLUMN     "releaseId" TEXT;

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN     "releaseId" TEXT;

-- CreateTable
CREATE TABLE "ReleaseClosureCode" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseClosureCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Release" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "stage" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "statusComment" TEXT,
    "priorityId" TEXT,
    "riskId" TEXT,
    "siteId" TEXT,
    "groupId" TEXT,
    "servicesAffected" TEXT,
    "requesterId" TEXT,
    "managerId" TEXT,
    "engineerId" TEXT,
    "reviewerId" TEXT,
    "uatOwnerId" TEXT,
    "devHeadId" TEXT,
    "qaManagerId" TEXT,
    "createdById" TEXT,
    "rolloutPlan" TEXT,
    "backoutPlan" TEXT,
    "stageNotes" JSONB,
    "scheduledStart" TIMESTAMP(3),
    "scheduledEnd" TIMESTAMP(3),
    "closureCodeId" TEXT,
    "closureComments" TEXT,
    "completedAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Release_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleaseChangeLink" (
    "releaseId" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseChangeLink_pkey" PRIMARY KEY ("releaseId","changeId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseClosureCode_name_key" ON "ReleaseClosureCode"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Release_number_key" ON "Release"("number");

-- CreateIndex
CREATE INDEX "Release_stage_statusId_idx" ON "Release"("stage", "statusId");

-- CreateIndex
CREATE INDEX "Release_managerId_idx" ON "Release"("managerId");

-- CreateIndex
CREATE INDEX "Release_groupId_idx" ON "Release"("groupId");

-- CreateIndex
CREATE INDEX "Release_isDeleted_createdAt_idx" ON "Release"("isDeleted", "createdAt");

-- CreateIndex
CREATE INDEX "ReleaseChangeLink_changeId_idx" ON "ReleaseChangeLink"("changeId");

-- CreateIndex
CREATE INDEX "TimeEntry_releaseId_idx" ON "TimeEntry"("releaseId");

-- CreateIndex
CREATE INDEX "WorkNote_releaseId_createdAt_idx" ON "WorkNote"("releaseId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkTask_releaseId_idx" ON "WorkTask"("releaseId");

-- AddForeignKey
ALTER TABLE "WorkNote" ADD CONSTRAINT "WorkNote_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "StageStatus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "ChangeRisk"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TechnicianGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_uatOwnerId_fkey" FOREIGN KEY ("uatOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_devHeadId_fkey" FOREIGN KEY ("devHeadId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_qaManagerId_fkey" FOREIGN KEY ("qaManagerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_closureCodeId_fkey" FOREIGN KEY ("closureCodeId") REFERENCES "ReleaseClosureCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseChangeLink" ADD CONSTRAINT "ReleaseChangeLink_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseChangeLink" ADD CONSTRAINT "ReleaseChangeLink_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Release numbers (RL-n).
CREATE SEQUENCE IF NOT EXISTS "release_number_seq" START 1;

-- Notes, tasks and time entries belong to exactly one problem, change or release.
ALTER TABLE "WorkNote" DROP CONSTRAINT "WorkNote_one_owner";
ALTER TABLE "WorkNote" ADD CONSTRAINT "WorkNote_one_owner" CHECK (num_nonnulls("problemId", "changeId", "releaseId") = 1);
ALTER TABLE "WorkTask" DROP CONSTRAINT "WorkTask_one_owner";
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_one_owner" CHECK (num_nonnulls("problemId", "changeId", "releaseId") = 1);
ALTER TABLE "TimeEntry" DROP CONSTRAINT "TimeEntry_one_owner";
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_one_owner" CHECK (num_nonnulls("problemId", "changeId", "releaseId") = 1);
