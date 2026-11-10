-- CreateEnum
CREATE TYPE "ApprovalRule" AS ENUM ('ANYONE', 'EVERYONE', 'FIRST_RESPONSE');

-- AlterTable
ALTER TABLE "Problem" ADD COLUMN     "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'NOT_CONFIGURED';

-- CreateTable
CREATE TABLE "ProblemApprovalLevel" (
    "id" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "rule" "ApprovalRule" NOT NULL DEFAULT 'ANYONE',
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProblemApprovalLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemApproval" (
    "id" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "status" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "actedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProblemApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProblemApprovalLevel_problemId_position_key" ON "ProblemApprovalLevel"("problemId", "position");

-- CreateIndex
CREATE INDEX "ProblemApproval_approverId_status_idx" ON "ProblemApproval"("approverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemApproval_levelId_approverId_key" ON "ProblemApproval"("levelId", "approverId");

-- AddForeignKey
ALTER TABLE "ProblemApprovalLevel" ADD CONSTRAINT "ProblemApprovalLevel_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemApprovalLevel" ADD CONSTRAINT "ProblemApprovalLevel_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemApproval" ADD CONSTRAINT "ProblemApproval_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "ProblemApprovalLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemApproval" ADD CONSTRAINT "ProblemApproval_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

