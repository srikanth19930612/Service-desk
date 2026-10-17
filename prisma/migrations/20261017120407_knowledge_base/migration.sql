-- CreateEnum
CREATE TYPE "SolutionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "solutionId" TEXT;

-- CreateTable
CREATE TABLE "SolutionTopic" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolutionTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Solution" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topicId" TEXT,
    "status" "SolutionStatus" NOT NULL DEFAULT 'DRAFT',
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "authorId" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "reviewAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "views" INTEGER NOT NULL DEFAULT 0,
    "helpfulCount" INTEGER NOT NULL DEFAULT 0,
    "unhelpfulCount" INTEGER NOT NULL DEFAULT 0,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "search" tsvector,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Solution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolutionFeedback" (
    "solutionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolutionFeedback_pkey" PRIMARY KEY ("solutionId","userId")
);

-- CreateTable
CREATE TABLE "RequestSolution" (
    "requestId" TEXT NOT NULL,
    "solutionId" TEXT NOT NULL,
    "relation" TEXT NOT NULL DEFAULT 'APPLIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestSolution_pkey" PRIMARY KEY ("requestId","solutionId")
);

-- CreateIndex
CREATE UNIQUE INDEX "SolutionTopic_parentId_name_key" ON "SolutionTopic"("parentId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Solution_number_key" ON "Solution"("number");

-- CreateIndex
CREATE INDEX "Solution_status_isDeleted_idx" ON "Solution"("status", "isDeleted");

-- CreateIndex
CREATE INDEX "Solution_topicId_idx" ON "Solution"("topicId");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_solutionId_fkey" FOREIGN KEY ("solutionId") REFERENCES "Solution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionTopic" ADD CONSTRAINT "SolutionTopic_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "SolutionTopic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solution" ADD CONSTRAINT "Solution_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "SolutionTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solution" ADD CONSTRAINT "Solution_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solution" ADD CONSTRAINT "Solution_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionFeedback" ADD CONSTRAINT "SolutionFeedback_solutionId_fkey" FOREIGN KEY ("solutionId") REFERENCES "Solution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionFeedback" ADD CONSTRAINT "SolutionFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestSolution" ADD CONSTRAINT "RequestSolution_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestSolution" ADD CONSTRAINT "RequestSolution_solutionId_fkey" FOREIGN KEY ("solutionId") REFERENCES "Solution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Solution numbers (SOL-n).
CREATE SEQUENCE IF NOT EXISTS solution_number_seq START 1;

-- Full-text search: title weighs most, then keywords, then content.
CREATE OR REPLACE FUNCTION solution_search_update() RETURNS trigger AS $$
BEGIN
  NEW."search" :=
    setweight(to_tsvector('english', coalesce(NEW."title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce(array_to_string(NEW."keywords", ' '), '')), 'B') ||
    setweight(to_tsvector('english', coalesce(NEW."content", '')), 'C');
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER solution_search_trigger
  BEFORE INSERT OR UPDATE OF "title", "keywords", "content" ON "Solution"
  FOR EACH ROW EXECUTE FUNCTION solution_search_update();

CREATE INDEX "Solution_search_idx" ON "Solution" USING GIN ("search");
