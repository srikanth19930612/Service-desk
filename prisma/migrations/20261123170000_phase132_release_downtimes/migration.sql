-- AlterTable
ALTER TABLE "CiDowntime" ADD COLUMN     "releaseId" TEXT;

-- CreateIndex
CREATE INDEX "CiDowntime_releaseId_idx" ON "CiDowntime"("releaseId");

-- AddForeignKey
ALTER TABLE "CiDowntime" ADD CONSTRAINT "CiDowntime_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE CASCADE ON UPDATE CASCADE;

