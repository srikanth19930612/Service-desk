-- CreateTable
CREATE TABLE "ReleaseApprovalLevel" (
    "id" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "rule" "ApprovalRule" NOT NULL DEFAULT 'ANYONE',
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseApprovalLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleaseApproval" (
    "id" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "actedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseApprovalLevel_releaseId_stage_position_key" ON "ReleaseApprovalLevel"("releaseId", "stage", "position");

-- CreateIndex
CREATE INDEX "ReleaseApproval_approverId_status_idx" ON "ReleaseApproval"("approverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseApproval_levelId_approverId_key" ON "ReleaseApproval"("levelId", "approverId");

-- AddForeignKey
ALTER TABLE "ReleaseApprovalLevel" ADD CONSTRAINT "ReleaseApprovalLevel_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseApprovalLevel" ADD CONSTRAINT "ReleaseApprovalLevel_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseApproval" ADD CONSTRAINT "ReleaseApproval_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "ReleaseApprovalLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseApproval" ADD CONSTRAINT "ReleaseApproval_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

