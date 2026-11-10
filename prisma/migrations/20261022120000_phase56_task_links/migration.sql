-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN     "projectTaskId" TEXT,
ADD COLUMN     "workTaskId" TEXT;

-- AlterTable
ALTER TABLE "Worklog" ADD COLUMN     "requestTaskId" TEXT;

-- CreateTable
CREATE TABLE "RequestTaskLink" (
    "taskId" TEXT NOT NULL,
    "dependsOnId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestTaskLink_pkey" PRIMARY KEY ("taskId","dependsOnId")
);

-- CreateTable
CREATE TABLE "WorkTaskLink" (
    "taskId" TEXT NOT NULL,
    "dependsOnId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkTaskLink_pkey" PRIMARY KEY ("taskId","dependsOnId")
);

-- CreateTable
CREATE TABLE "ProjectTaskLink" (
    "taskId" TEXT NOT NULL,
    "dependsOnId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectTaskLink_pkey" PRIMARY KEY ("taskId","dependsOnId")
);

-- CreateIndex
CREATE INDEX "RequestTaskLink_dependsOnId_idx" ON "RequestTaskLink"("dependsOnId");

-- CreateIndex
CREATE INDEX "WorkTaskLink_dependsOnId_idx" ON "WorkTaskLink"("dependsOnId");

-- CreateIndex
CREATE INDEX "ProjectTaskLink_dependsOnId_idx" ON "ProjectTaskLink"("dependsOnId");

-- AddForeignKey
ALTER TABLE "Worklog" ADD CONSTRAINT "Worklog_requestTaskId_fkey" FOREIGN KEY ("requestTaskId") REFERENCES "RequestTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_workTaskId_fkey" FOREIGN KEY ("workTaskId") REFERENCES "WorkTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_projectTaskId_fkey" FOREIGN KEY ("projectTaskId") REFERENCES "ProjectTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestTaskLink" ADD CONSTRAINT "RequestTaskLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "RequestTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestTaskLink" ADD CONSTRAINT "RequestTaskLink_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "RequestTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskLink" ADD CONSTRAINT "WorkTaskLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTaskLink" ADD CONSTRAINT "WorkTaskLink_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "WorkTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTaskLink" ADD CONSTRAINT "ProjectTaskLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ProjectTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTaskLink" ADD CONSTRAINT "ProjectTaskLink_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "ProjectTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

