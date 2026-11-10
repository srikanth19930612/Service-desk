-- AlterTable
ALTER TABLE "Ci" ADD COLUMN     "managedById" TEXT;

-- CreateTable
CREATE TABLE "CiDowntime" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "typeId" TEXT,
    "scheduledStart" TIMESTAMP(3) NOT NULL,
    "scheduledEnd" TIMESTAMP(3) NOT NULL,
    "actualStart" TIMESTAMP(3),
    "actualEnd" TIMESTAMP(3),
    "startNoticeFor" TIMESTAMP(3),
    "endNoticeFor" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CiDowntime_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CiDowntimeCi" (
    "downtimeId" TEXT NOT NULL,
    "ciId" TEXT NOT NULL,

    CONSTRAINT "CiDowntimeCi_pkey" PRIMARY KEY ("downtimeId","ciId")
);

-- CreateIndex
CREATE INDEX "CiDowntime_scheduledStart_idx" ON "CiDowntime"("scheduledStart");

-- CreateIndex
CREATE INDEX "CiDowntimeCi_ciId_idx" ON "CiDowntimeCi"("ciId");

-- AddForeignKey
ALTER TABLE "Ci" ADD CONSTRAINT "Ci_managedById_fkey" FOREIGN KEY ("managedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiDowntime" ADD CONSTRAINT "CiDowntime_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "DowntimeType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiDowntime" ADD CONSTRAINT "CiDowntime_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiDowntimeCi" ADD CONSTRAINT "CiDowntimeCi_downtimeId_fkey" FOREIGN KEY ("downtimeId") REFERENCES "CiDowntime"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiDowntimeCi" ADD CONSTRAINT "CiDowntimeCi_ciId_fkey" FOREIGN KEY ("ciId") REFERENCES "Ci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

