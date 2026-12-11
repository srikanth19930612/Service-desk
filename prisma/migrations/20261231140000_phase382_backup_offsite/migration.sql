-- Phase 382: off-site copies of the backups asked for in Setup > Backups. The destination is kept
-- on each backup as it was when asked for, and the server's backup timer records how the copy went.
-- Only nullable columns are added: no row changes.
ALTER TABLE "BackupJob"
    ADD COLUMN "offsiteAccount" TEXT,
    ADD COLUMN "offsiteContainer" TEXT,
    ADD COLUMN "offsiteStatus" TEXT,
    ADD COLUMN "offsiteStartedAt" TIMESTAMP(3),
    ADD COLUMN "offsiteFinishedAt" TIMESTAMP(3),
    ADD COLUMN "offsiteError" TEXT;