-- SEC-35: the SHA-256 of a backup's two files, recorded by scripts/backup.sh. The restore, the drill
-- and the off-site copy compare the files with them. Null: a backup from before this.
-- Only nullable columns are added: no row changes.
ALTER TABLE "BackupRun"
    ADD COLUMN "dbSha256" TEXT,
    ADD COLUMN "filesSha256" TEXT;
