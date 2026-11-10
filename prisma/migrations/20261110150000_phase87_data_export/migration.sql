-- CreateEnum
CREATE TYPE "DataExportStatus" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "DataExport" (
    "id" TEXT NOT NULL,
    "createdById" TEXT,
    "modules" TEXT[],
    "fromDate" TIMESTAMP(3),
    "toDate" TIMESTAMP(3),
    "format" TEXT NOT NULL,
    "status" "DataExportStatus" NOT NULL DEFAULT 'RUNNING',
    "storageKey" TEXT,
    "fileName" TEXT,
    "counts" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "DataExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DataExport_createdAt_idx" ON "DataExport"("createdAt");

-- AddForeignKey
ALTER TABLE "DataExport" ADD CONSTRAINT "DataExport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- CSV or XLSX only.
ALTER TABLE "DataExport" ADD CONSTRAINT "DataExport_format" CHECK ("format" IN ('CSV', 'XLSX'));
