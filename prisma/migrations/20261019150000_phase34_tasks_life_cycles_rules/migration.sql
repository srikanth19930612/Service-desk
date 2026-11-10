-- Phase 34: shared task fields, task template fields, problem and asset life cycles, form rules per
-- module, approval reminder tracking.

-- CreateEnum
CREATE TYPE "FormRuleModule" AS ENUM ('REQUEST', 'PROBLEM', 'CHANGE', 'RELEASE');

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "actualEnd" TIMESTAMP(3),
ADD COLUMN     "actualStart" TIMESTAMP(3),
ADD COLUMN     "additionalCost" DECIMAL(12,2),
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "notifyBeforeMinutes" INTEGER,
ADD COLUMN     "percentComplete" INTEGER,
ADD COLUMN     "priorityId" TEXT,
ADD COLUMN     "scheduledEnd" TIMESTAMP(3),
ADD COLUMN     "scheduledStart" TIMESTAMP(3),
ADD COLUMN     "startRemindedFor" TIMESTAMP(3),
ADD COLUMN     "taskTypeId" TEXT;

-- AlterTable
ALTER TABLE "Approval" ADD COLUMN     "remindedAt" TIMESTAMP(3),
ADD COLUMN     "reminderCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "FormRule" ADD COLUMN     "module" "FormRuleModule" NOT NULL DEFAULT 'REQUEST',
ADD COLUMN     "moduleTemplateId" TEXT,
ADD COLUMN     "onCreate" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "onEdit" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Problem" ADD COLUMN     "lifeCycleId" TEXT;

-- AlterTable
ALTER TABLE "ProblemTemplate" ADD COLUMN     "lifeCycleId" TEXT;

-- AlterTable
ALTER TABLE "ProjectTask" ADD COLUMN     "actualEnd" TIMESTAMP(3),
ADD COLUMN     "actualStart" TIMESTAMP(3),
ADD COLUMN     "additionalCost" DECIMAL(12,2),
ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "notifyBeforeMinutes" INTEGER,
ADD COLUMN     "priorityId" TEXT,
ADD COLUMN     "startRemindedFor" TIMESTAMP(3),
ADD COLUMN     "taskTypeId" TEXT;

-- AlterTable
ALTER TABLE "RequestTask" ADD COLUMN     "actualEnd" TIMESTAMP(3),
ADD COLUMN     "actualStart" TIMESTAMP(3),
ADD COLUMN     "additionalCost" DECIMAL(12,2),
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "notifyBeforeMinutes" INTEGER,
ADD COLUMN     "percentComplete" INTEGER,
ADD COLUMN     "priorityId" TEXT,
ADD COLUMN     "scheduledEnd" TIMESTAMP(3),
ADD COLUMN     "scheduledStart" TIMESTAMP(3),
ADD COLUMN     "startRemindedFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TaskTemplate" ADD COLUMN     "additionalCost" DECIMAL(12,2),
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "notifyBeforeMinutes" INTEGER,
ADD COLUMN     "priorityId" TEXT;

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN     "actualEnd" TIMESTAMP(3),
ADD COLUMN     "actualStart" TIMESTAMP(3),
ADD COLUMN     "additionalCost" DECIMAL(12,2),
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "notifyBeforeMinutes" INTEGER,
ADD COLUMN     "percentComplete" INTEGER,
ADD COLUMN     "priorityId" TEXT,
ADD COLUMN     "scheduledEnd" TIMESTAMP(3),
ADD COLUMN     "scheduledStart" TIMESTAMP(3),
ADD COLUMN     "startRemindedFor" TIMESTAMP(3),
ADD COLUMN     "taskTypeId" TEXT;

-- CreateTable
CREATE TABLE "ProblemLifeCycle" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProblemLifeCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemLifeCycleTransition" (
    "id" TEXT NOT NULL,
    "lifeCycleId" TEXT NOT NULL,
    "fromStatus" "ProblemStatus" NOT NULL,
    "toStatus" "ProblemStatus" NOT NULL,
    "label" TEXT,
    "requiredFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "onlyAssignee" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProblemLifeCycleTransition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetLifeCycle" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "productTypeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetLifeCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetLifeCycleTransition" (
    "id" TEXT NOT NULL,
    "lifeCycleId" TEXT NOT NULL,
    "fromStateId" TEXT NOT NULL,
    "toStateId" TEXT NOT NULL,
    "label" TEXT,
    "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AssetLifeCycleTransition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProblemLifeCycle_name_key" ON "ProblemLifeCycle"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemLifeCycleTransition_lifeCycleId_fromStatus_toStatus_key" ON "ProblemLifeCycleTransition"("lifeCycleId", "fromStatus", "toStatus");

-- CreateIndex
CREATE UNIQUE INDEX "AssetLifeCycle_name_key" ON "AssetLifeCycle"("name");

-- CreateIndex
CREATE UNIQUE INDEX "AssetLifeCycleTransition_lifeCycleId_fromStateId_toStateId_key" ON "AssetLifeCycleTransition"("lifeCycleId", "fromStateId", "toStateId");

-- AddForeignKey
ALTER TABLE "RequestTask" ADD CONSTRAINT "RequestTask_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Problem" ADD CONSTRAINT "Problem_lifeCycleId_fkey" FOREIGN KEY ("lifeCycleId") REFERENCES "ProblemLifeCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_taskTypeId_fkey" FOREIGN KEY ("taskTypeId") REFERENCES "TaskType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TechnicianGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_taskTypeId_fkey" FOREIGN KEY ("taskTypeId") REFERENCES "TaskType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TechnicianGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemLifeCycleTransition" ADD CONSTRAINT "ProblemLifeCycleTransition_lifeCycleId_fkey" FOREIGN KEY ("lifeCycleId") REFERENCES "ProblemLifeCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetLifeCycleTransition" ADD CONSTRAINT "AssetLifeCycleTransition_lifeCycleId_fkey" FOREIGN KEY ("lifeCycleId") REFERENCES "AssetLifeCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetLifeCycleTransition" ADD CONSTRAINT "AssetLifeCycleTransition_fromStateId_fkey" FOREIGN KEY ("fromStateId") REFERENCES "AssetState"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetLifeCycleTransition" ADD CONSTRAINT "AssetLifeCycleTransition_toStateId_fkey" FOREIGN KEY ("toStateId") REFERENCES "AssetState"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemTemplate" ADD CONSTRAINT "ProblemTemplate_lifeCycleId_fkey" FOREIGN KEY ("lifeCycleId") REFERENCES "ProblemLifeCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "Priority"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_taskTypeId_fkey" FOREIGN KEY ("taskTypeId") REFERENCES "TaskType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

