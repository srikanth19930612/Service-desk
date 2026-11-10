-- AlterTable
ALTER TABLE "CiDowntime" ADD COLUMN     "servicesAffected" TEXT;

-- CreateTable
CREATE TABLE "CiDowntimeChange" (
    "downtimeId" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,

    CONSTRAINT "CiDowntimeChange_pkey" PRIMARY KEY ("downtimeId","changeId")
);

-- CreateIndex
CREATE INDEX "CiDowntimeChange_changeId_idx" ON "CiDowntimeChange"("changeId");

-- AddForeignKey
ALTER TABLE "CiDowntimeChange" ADD CONSTRAINT "CiDowntimeChange_downtimeId_fkey" FOREIGN KEY ("downtimeId") REFERENCES "CiDowntime"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiDowntimeChange" ADD CONSTRAINT "CiDowntimeChange_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "Change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

