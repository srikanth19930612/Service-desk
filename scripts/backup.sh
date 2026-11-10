#!/usr/bin/env bash
# Backs up the production stack: the database (pg_dump custom format) and the attachment
# storage (tar.gz), into ./backups (or BACKUP_DIR). Keeps KEEP_DAYS days (default 14).
#
#   scripts/backup.sh
#   BACKUP_DIR=/mnt/backups KEEP_DAYS=30 scripts/backup.sh
#
# Run it from the project folder, e.g. nightly from cron:
#   15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1
# Copy the backup folder off the server too: a backup on the same disk is not a backup.
set -euo pipefail

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"
db_file="$BACKUP_DIR/db-$STAMP.dump"
files_file="$BACKUP_DIR/storage-$STAMP.tar.gz"
# A failed step leaves no partial files behind.
trap 'rm -f "$db_file.part" "$files_file.part"' ERR

echo "[backup] database -> $db_file"
# Written to a temporary name first, so a failed dump never looks like a good backup.
# The pg-boss job queue (schema pgboss) is short-lived state the worker recreates; it is left
# out so a restore never fights its partitioned tables.
$COMPOSE exec -T db pg_dump -U servicedesk -d servicedesk -Fc --no-owner --exclude-schema=pgboss > "$db_file.part"
mv "$db_file.part" "$db_file"

echo "[backup] attachments -> $files_file"
$COMPOSE exec -T web tar czf - -C /data storage > "$files_file.part"
mv "$files_file.part" "$files_file"

# Check the dump can be read before calling it done.
$COMPOSE exec -T db pg_restore --list < "$db_file" > /dev/null
echo "[backup] verified $(wc -c < "$db_file") bytes of database dump"

# Recorded in the database, so Setup > System status and its alerts know the newest backup.
# A backup that cannot be recorded is still a good backup: say so and carry on.
db_bytes="$(wc -c < "$db_file" | tr -d ' ')"
files_bytes="$(wc -c < "$files_file" | tr -d ' ')"
if $COMPOSE exec -T db psql -U servicedesk -d servicedesk -v ON_ERROR_STOP=1 -q \
  -c "INSERT INTO \"BackupRun\" (\"at\", \"name\", \"dbBytes\", \"filesBytes\") VALUES (now() AT TIME ZONE 'UTC', '$STAMP', $db_bytes, $files_bytes)" > /dev/null; then
  echo "[backup] recorded in the database"
else
  echo "[backup] warning: the backup could not be recorded in the database; Setup > System status will not see it" >&2
fi

if [[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] && [ "$KEEP_DAYS" -gt 0 ]; then
  # Only this script's own files in the backup folder.
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'storage-*.tar.gz' \) -mtime +"$KEEP_DAYS" -print -delete
fi
echo "[backup] done"
