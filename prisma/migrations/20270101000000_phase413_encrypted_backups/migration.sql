-- Phase 413: whether a backup's two files are encrypted (scripts/backup.sh with BACKUP_PASSPHRASE_FILE).
ALTER TABLE "BackupRun" ADD COLUMN "encrypted" BOOLEAN NOT NULL DEFAULT false;
