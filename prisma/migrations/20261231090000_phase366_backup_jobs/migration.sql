-- Phase 366: backups asked for in Setup > Backups (by schedule or "Back up now"), taken and
-- reported on by the server's backup timer (scripts/backup.sh --queue).
CREATE TYPE "BackupJobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'EXPIRED');

CREATE TABLE "BackupJob" (
    "id" SERIAL NOT NULL,
    "trigger" TEXT NOT NULL,
    "slotAt" TIMESTAMP(3),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestedById" TEXT,
    "status" "BackupJobStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "folder" TEXT NOT NULL DEFAULT '',
    "keepDays" INTEGER NOT NULL,
    "runName" TEXT,
    "error" TEXT,

    CONSTRAINT "BackupJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BackupJob_slotAt_key" ON "BackupJob"("slotAt");

CREATE INDEX "BackupJob_status_requestedAt_idx" ON "BackupJob"("status", "requestedAt");

ALTER TABLE "BackupJob" ADD CONSTRAINT "BackupJob_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Where each backup was written, so the restore drill and the off-site copy follow the chosen folder.
ALTER TABLE "BackupRun" ADD COLUMN "folder" TEXT;
