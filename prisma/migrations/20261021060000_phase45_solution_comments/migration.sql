-- CreateTable
CREATE TABLE "SolutionComment" (
    "id" TEXT NOT NULL,
    "solutionId" TEXT NOT NULL,
    "authorId" TEXT,
    "parentId" TEXT,
    "body" TEXT NOT NULL,
    "showToRequester" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),

    CONSTRAINT "SolutionComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SolutionComment_solutionId_createdAt_idx" ON "SolutionComment"("solutionId", "createdAt");

-- CreateIndex
CREATE INDEX "SolutionComment_parentId_idx" ON "SolutionComment"("parentId");

-- AddForeignKey
ALTER TABLE "SolutionComment" ADD CONSTRAINT "SolutionComment_solutionId_fkey" FOREIGN KEY ("solutionId") REFERENCES "Solution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionComment" ADD CONSTRAINT "SolutionComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionComment" ADD CONSTRAINT "SolutionComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "SolutionComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

