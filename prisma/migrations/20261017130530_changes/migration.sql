-- CreateEnum
CREATE TYPE "StageModule" AS ENUM ('CHANGE', 'RELEASE');

-- CreateEnum
CREATE TYPE "WorkflowKind" AS ENUM ('GENERAL', 'EMERGENCY', 'STANDARD');

-- CreateEnum
CREATE TYPE "CabStatus" AS ENUM ('NOT_REQUESTED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ChangeRequestRelation" AS ENUM ('INITIATED', 'CAUSED');

-- CreateEnum
CREATE TYPE "WindowKind" AS ENUM ('FREEZE', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "WindowRecurrence" AS ENUM ('NONE', 'DAILY', 'WEEKLY', 'MONTHLY');

-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN     "changeId" TEXT;

-- AlterTable
ALTER TABLE "WorkNote" ADD COLUMN     "changeId" TEXT;

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN     "changeId" TEXT;

-- CreateTable
CREATE TABLE "StageStatus" (
    "id" TEXT NOT NULL,
    "module" "StageModule" NOT NULL,
    "stage" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "systemKey" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "notifyRoles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StageStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeWorkflow" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "WorkflowKind" NOT NULL DEFAULT 'GENERAL',
    "stages" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeWorkflow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "isEmergency" BOOLEAN NOT NULL DEFAULT false,
    "workflowId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRisk" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeReason" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeReason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeClosureCode" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeClosureCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cab" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cab_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CabMember" (
    "cabId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "CabMember_pkey" PRIMARY KEY ("cabId","userId")
);

-- CreateTable
CREATE TABLE "Change" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "changeTypeId" TEXT,
    "workflowId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "statusComment" TEXT,
    "priorityId" TEXT,
    "impactId" TEXT,
    "urgencyId" TEXT,
    "riskId" TEXT,
    "reasonId" TEXT,
    "siteId" TEXT,
    "groupId" TEXT,
    "categoryId" TEXT,
    "subCategoryId" TEXT,
    "itemId" TEXT,
    "servicesAffected" TEXT,
    "retrospective" BOOLEAN NOT NULL DEFAULT false,
    "requesterId" TEXT,
    "ownerId" TEXT,
    "managerId" TEXT,
    "implementerId" TEXT,
    "reviewerId" TEXT,
    "lineManagerId" TEXT,
    "uatOwnerId" TEXT,
    "createdById" TEXT,
    "cabId" TEXT,
    "cabStatus" "CabStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
    "impactDetails" TEXT,
    "rolloutPlan" TEXT,
    "backoutPlan" TEXT,
    "checklist" TEXT,
    "stageNotes" JSONB,
    "scheduledStart" TIMESTAMP(3),
    "scheduledEnd" TIMESTAMP(3),
    "downtimeStart" TIMESTAMP(3),
    "downtimeEnd" TIMESTAMP(3),
    "closureCodeId" TEXT,
    "closureComments" TEXT,
    "completedAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequestLink" (
    "changeId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "relation" "ChangeRequestRelation" NOT NULL DEFAULT 'INITIATED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequestLink_pkey" PRIMARY KEY ("changeId","requestId")
);

-- CreateTable
CREATE TABLE "ChangeProblemLink" (
    "changeId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeProblemLink_pkey" PRIMARY KEY ("changeId","problemId")
);

-- CreateTable
CREATE TABLE "CabRound" (
    "id" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "cabName" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "CabRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CabVote" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "CabVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeWindow" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "WindowKind" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "recurrence" "WindowRecurrence" NOT NULL DEFAULT 'NONE',
    "interval" INTEGER NOT NULL DEFAULT 1,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "until" TIMESTAMP(3),
    "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "changeTypeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeWindow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StageStatus_module_stage_name_key" ON "StageStatus"("module", "stage", "name");

-- CreateIndex
CREATE UNIQUE INDEX "StageStatus_module_systemKey_key" ON "StageStatus"("module", "systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeWorkflow_name_key" ON "ChangeWorkflow"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeType_name_key" ON "ChangeType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRisk_name_key" ON "ChangeRisk"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeReason_name_key" ON "ChangeReason"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeClosureCode_name_key" ON "ChangeClosureCode"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Cab_name_key" ON "Cab"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Change_number_key" ON "Change"("number");

-- CreateIndex
CREATE INDEX "Change_stage_statusId_idx" ON "Change"("stage", "statusId");

-- CreateIndex
CREATE INDEX "Change_ownerId_idx" ON "Change"("ownerId");

-- CreateIndex
CREATE INDEX "Change_groupId_idx" ON "Change"("groupId");

-- CreateIndex
CREATE INDEX "Change_scheduledStart_idx" ON "Change"("scheduledStart");

-- CreateIndex
CREATE INDEX "Change_isDeleted_createdAt_idx" ON "Change"("isDeleted", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeRequestLink_requestId_idx" ON "ChangeRequestLink"("requestId");

-- CreateIndex
CREATE INDEX "ChangeProblemLink_problemId_idx" ON "ChangeProblemLink"("problemId");

-- CreateIndex
CREATE UNIQUE INDEX "CabRound_changeId_round_key" ON "CabRound"("changeId", "round");

-- CreateIndex
CREATE INDEX "CabVote_approverId_decision_idx" ON "CabVote"("approverId", "decision");

-- CreateIndex
CREATE UNIQUE INDEX "CabVote_roundId_approverId_key" ON "CabVote"("roundId", "approverId");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeWindow_name_key" ON "ChangeWindow"("name");

-- CreateIndex
CREATE INDEX "TimeEntry_changeId_idx" ON "TimeEntry"("changeId");

-- CreateIndex
CREATE INDEX "WorkNote_changeId_createdAt_idx" ON "WorkNote"("changeId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkTask_changeId_idx" ON "WorkTask"("changeId");

-- AddForeignKey
ALTER TABLE "WorkNote" ADD CONSTRAINT "WorkNote_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeType" ADD CONSTRAINT "ChangeType_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ChangeWorkflow"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CabMember" ADD CONSTRAINT "CabMember_cabId_fkey" FOREIGN KEY ("cabId") REFERENCES "Cab"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CabMember" ADD CONSTRAINT "CabMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_changeTypeId_fkey" FOREIGN KEY ("changeTypeId") REFERENCES "ChangeType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ChangeWorkflow"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "StageStatus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_impactId_fkey" FOREIGN KEY ("impactId") REFERENCES "Impact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_urgencyId_fkey" FOREIGN KEY ("urgencyId") REFERENCES "Urgency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "ChangeRisk"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_reasonId_fkey" FOREIGN KEY ("reasonId") REFERENCES "ChangeReason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TechnicianGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "SubCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_implementerId_fkey" FOREIGN KEY ("implementerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_lineManagerId_fkey" FOREIGN KEY ("lineManagerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_uatOwnerId_fkey" FOREIGN KEY ("uatOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_cabId_fkey" FOREIGN KEY ("cabId") REFERENCES "Cab"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_closureCodeId_fkey" FOREIGN KEY ("closureCodeId") REFERENCES "ChangeClosureCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestLink" ADD CONSTRAINT "ChangeRequestLink_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequestLink" ADD CONSTRAINT "ChangeRequestLink_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeProblemLink" ADD CONSTRAINT "ChangeProblemLink_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeProblemLink" ADD CONSTRAINT "ChangeProblemLink_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CabRound" ADD CONSTRAINT "CabRound_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CabVote" ADD CONSTRAINT "CabVote_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "CabRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CabVote" ADD CONSTRAINT "CabVote_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Change numbers (CH-n).
CREATE SEQUENCE IF NOT EXISTS "change_number_seq" START 1;

-- Notes, tasks and time entries belong to exactly one problem or change.
ALTER TABLE "WorkNote" DROP CONSTRAINT "WorkNote_one_owner";
ALTER TABLE "WorkNote" ADD CONSTRAINT "WorkNote_one_owner" CHECK (num_nonnulls("problemId", "changeId") = 1);
ALTER TABLE "WorkTask" DROP CONSTRAINT "WorkTask_one_owner";
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_one_owner" CHECK (num_nonnulls("problemId", "changeId") = 1);
ALTER TABLE "TimeEntry" DROP CONSTRAINT "TimeEntry_one_owner";
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_one_owner" CHECK (num_nonnulls("problemId", "changeId") = 1);
