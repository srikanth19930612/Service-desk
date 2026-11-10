-- AlterTable
ALTER TABLE "User" ADD COLUMN     "dashboardLayout" JSONB;

-- CreateTable
CREATE TABLE "RequestShare" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sharedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RequestShare_userId_idx" ON "RequestShare"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RequestShare_requestId_userId_key" ON "RequestShare"("requestId", "userId");

-- AddForeignKey
ALTER TABLE "RequestShare" ADD CONSTRAINT "RequestShare_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestShare" ADD CONSTRAINT "RequestShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestShare" ADD CONSTRAINT "RequestShare_sharedById_fkey" FOREIGN KEY ("sharedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
