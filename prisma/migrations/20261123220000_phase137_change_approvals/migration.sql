-- CreateTable
CREATE TABLE "ChangeApprovalLevel" (
    "id" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,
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

    CONSTRAINT "ChangeApprovalLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeApproval" (
    "id" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "actedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChangeApprovalLevel_changeId_stage_position_key" ON "ChangeApprovalLevel"("changeId", "stage", "position");

-- CreateIndex
CREATE INDEX "ChangeApproval_approverId_status_idx" ON "ChangeApproval"("approverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeApproval_levelId_approverId_key" ON "ChangeApproval"("levelId", "approverId");

-- AddForeignKey
ALTER TABLE "ChangeApprovalLevel" ADD CONSTRAINT "ChangeApprovalLevel_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeApprovalLevel" ADD CONSTRAINT "ChangeApprovalLevel_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeApproval" ADD CONSTRAINT "ChangeApproval_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "ChangeApprovalLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeApproval" ADD CONSTRAINT "ChangeApproval_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

