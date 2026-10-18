-- CreateEnum
CREATE TYPE "MailFilterKind" AS ENUM ('SENDER', 'DOMAIN', 'SUBJECT');

-- AlterEnum
ALTER TYPE "RecordFieldModule" ADD VALUE 'USER';

-- AlterTable
ALTER TABLE "Sla" ADD COLUMN     "includeWeekends" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "OperationalHoursException" (
    "id" TEXT NOT NULL,
    "operationalHoursId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "isWorkingDay" BOOLEAN NOT NULL DEFAULT true,
    "startMinute" INTEGER NOT NULL DEFAULT 540,
    "endMinute" INTEGER NOT NULL DEFAULT 1080,
    "note" TEXT,

    CONSTRAINT "OperationalHoursException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailFilterRule" (
    "id" TEXT NOT NULL,
    "kind" "MailFilterKind" NOT NULL,
    "value" TEXT NOT NULL,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailFilterRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRun" (
    "id" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "created" INTEGER NOT NULL,
    "updated" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OperationalHoursException_operationalHoursId_date_key" ON "OperationalHoursException"("operationalHoursId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "MailFilterRule_kind_value_key" ON "MailFilterRule"("kind", "value");

-- CreateIndex
CREATE INDEX "ImportRun_createdAt_idx" ON "ImportRun"("createdAt");

-- AddForeignKey
ALTER TABLE "OperationalHoursException" ADD CONSTRAINT "OperationalHoursException_operationalHoursId_fkey" FOREIGN KEY ("operationalHoursId") REFERENCES "OperationalHours"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRun" ADD CONSTRAINT "ImportRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing round-the-clock SLAs counted weekends and holidays; keep them doing so.
UPDATE "Sla" SET "includeWeekends" = true, "includeHolidays" = true WHERE "ignoreOperationalHours" = true;
