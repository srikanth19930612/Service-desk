-- CreateTable
CREATE TABLE "ReleaseProjectLink" (
    "releaseId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseProjectLink_pkey" PRIMARY KEY ("releaseId","projectId")
);

-- CreateTable
CREATE TABLE "ReleaseMilestoneLink" (
    "releaseId" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseMilestoneLink_pkey" PRIMARY KEY ("releaseId","milestoneId")
);

-- CreateIndex
CREATE INDEX "ReleaseProjectLink_projectId_idx" ON "ReleaseProjectLink"("projectId");

-- CreateIndex
CREATE INDEX "ReleaseMilestoneLink_milestoneId_idx" ON "ReleaseMilestoneLink"("milestoneId");

-- AddForeignKey
ALTER TABLE "ReleaseProjectLink" ADD CONSTRAINT "ReleaseProjectLink_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseProjectLink" ADD CONSTRAINT "ReleaseProjectLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseMilestoneLink" ADD CONSTRAINT "ReleaseMilestoneLink_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseMilestoneLink" ADD CONSTRAINT "ReleaseMilestoneLink_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "ProjectMilestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

