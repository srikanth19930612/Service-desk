#!/usr/bin/env bash
# Backs up the production stack: the database (pg_dump custom format) and the attachment
# storage (tar.gz), into ./backups (or BACKUP_DIR). Keeps KEEP_DAYS days (default 14), and
# never deletes the two newest backups.
#
#   scripts/backup.sh
#   BACKUP_DIR=/mnt/backups KEEP_DAYS=30 scripts/backup.sh
#
# Phase 366: backups on the schedule set in Setup > Backups. The server's backup timer runs
#   scripts/backup.sh --queue
# from cron every five minutes. Each time it checks in (Setup shows when it last did) and, when
# the schedule or "Back up now" has asked for a backup, makes it into the folder and for the days
# chosen there. A folder other than ./backups must be inside one of BACKUP_FOLDERS (in
# .env.deploy, separated by ":"); the timer checks it again before writing anything.
#   */5 * * * *  cd /opt/servicedesk && scripts/backup.sh --queue >> backups/backup.log 2>&1
#
# Without the schedule, run it nightly from cron instead:
#   15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1
# Copy the backup folder off the server too: a backup on the same disk is not a backup. With the
# timer, Setup > Backups can do it after each backup (Phase 382, scripts/backup-offsite.sh), or
# BACKUP_COPY_DIR in .env.deploy names a shared folder to copy to (Phase 396, scripts/backup-copy.sh).
#
# Phase 413: BACKUP_PASSPHRASE_FILE in .env.deploy names a file that holds a passphrase. The two
# files are then encrypted with it (gpg, AES-256) and named .gpg, here and in every copy. Keep a
# copy of the passphrase off the server: without it nobody can open the backups, you included.
set -euo pipefail
# Backups hold every request and password hash: readable by their owner only.
umask 077

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
# The app's own database role, not the superuser (SEC-34).
. "$(dirname "$0")/db-user.sh" "$COMPOSE"
# The checks on folders and files the scripts share (SEC-35).
. "$(dirname "$0")/backup-lib.sh"

# SQL read from standard input, so psql variables (-v name=value, used as :'name') quote values.
sql() { $COMPOSE exec -T db psql -U "$DB_USER" -d servicedesk -v ON_ERROR_STOP=1 -qAt "$@"; }

if [ "${1:-}" = "--queue" ]; then
  # Check in, so Setup > Backups and System status know the timer runs.
  echo "INSERT INTO \"Setting\" (\"key\", \"value\", \"updatedAt\") VALUES ('backupTimer', jsonb_build_object('lastSeenAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')), (now() AT TIME ZONE 'UTC')) ON CONFLICT (\"key\") DO UPDATE SET \"value\" = EXCLUDED.\"value\", \"updatedAt\" = (now() AT TIME ZONE 'UTC');" | sql > /dev/null

  # Phase 382: past this point one timer run at a time. An off-site copy can take longer than the
  # five minutes between runs; a run that finds another still working only checks in.
  if command -v flock > /dev/null 2>&1; then
    mkdir -p ./backups
    # The folder itself is the lock: a lock file could be a link to something else (SEC-35).
    exec 9< ./backups
    flock -n 9 || exit 0
  fi

  # Phase 396: recovery to the minute. A problem here never stops a backup; System status tells of it.
  if [ "$(owner_setting DB_ARCHIVE)" = on ]; then
    bash "$(dirname "$0")/wal.sh" || true
  fi

  # Take the oldest backup asked for, if any. Two timers never take the same one.
  job="$(echo "UPDATE \"BackupJob\" SET \"status\" = 'RUNNING', \"startedAt\" = (now() AT TIME ZONE 'UTC') WHERE \"id\" = (SELECT \"id\" FROM \"BackupJob\" WHERE \"status\" = 'PENDING' ORDER BY \"requestedAt\" LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING \"id\"::text || '|' || \"keepDays\"::text || '|' || coalesce(\"offsiteAccount\", '') || '|' || coalesce(\"offsiteContainer\", '') || '|' || \"folder\";" | sql)"
  [ -n "$job" ] || exit 0
  id="${job%%|*}"; rest="${job#*|}"; keep="${rest%%|*}"; rest="${rest#*|}"
  account="${rest%%|*}"; rest="${rest#*|}"; container="${rest%%|*}"; folder="${rest#*|}"

  finish() {
    # $1: DONE or FAILED; $2: the backup's name or the reason it failed.
    if [ "$1" = DONE ]; then
      echo "UPDATE \"BackupJob\" SET \"status\" = 'DONE', \"finishedAt\" = (now() AT TIME ZONE 'UTC'), \"runName\" = :'detail' WHERE \"id\" = :'job';" | sql -v job="$id" -v detail="$2" > /dev/null
    else
      echo "UPDATE \"BackupJob\" SET \"status\" = 'FAILED', \"finishedAt\" = (now() AT TIME ZONE 'UTC'), \"error\" = :'detail' WHERE \"id\" = :'job';" | sql -v job="$id" -v detail="$2" > /dev/null
    fi
  }

  if ! [[ "$id" =~ ^[0-9]+$ && "$keep" =~ ^[0-9]+$ ]] || [ "$keep" -lt 1 ]; then
    [[ "$id" =~ ^[0-9]+$ ]] && finish FAILED "The backup asked for could not be read."
    echo "[backup] could not read the backup asked for: $job" >&2
    exit 1
  fi

  # Never fewer days than the server's owner allows, whatever the database says (SEC-37).
  fewest="$(min_keep_days)"
  if [ "$keep" -lt "$fewest" ]; then
    echo "[backup] asked to keep $keep day(s); keeping $fewest, the fewest days this server allows (BACKUP_MIN_KEEP_DAYS)"
    keep="$fewest"
  fi

  dir="./backups"
  if [ -n "$folder" ]; then
    # The folder was checked when it was chosen; it is checked again here, where it is used.
    if ! check_backup_folder "$folder" create; then
      finish FAILED "$FOLDER_PROBLEM"
      echo "[backup] $FOLDER_PROBLEM" >&2
      exit 1
    fi
    # The real folder, so a link changed after the check leads nowhere else.
    dir="$FOLDER_REAL"
  fi

  # Phase 382: the off-site copy's outcome on the backup. $1: RUNNING, DONE or FAILED; $2: why it failed.
  offsite() {
    case "$1" in
      RUNNING) echo "UPDATE \"BackupJob\" SET \"offsiteStatus\" = 'RUNNING', \"offsiteStartedAt\" = (now() AT TIME ZONE 'UTC') WHERE \"id\" = :'job';" | sql -v job="$id" > /dev/null ;;
      DONE) echo "UPDATE \"BackupJob\" SET \"offsiteStatus\" = 'DONE', \"offsiteFinishedAt\" = (now() AT TIME ZONE 'UTC') WHERE \"id\" = :'job';" | sql -v job="$id" > /dev/null ;;
      *) echo "UPDATE \"BackupJob\" SET \"offsiteStatus\" = 'FAILED', \"offsiteFinishedAt\" = (now() AT TIME ZONE 'UTC'), \"offsiteError\" = :'detail' WHERE \"id\" = :'job';" | sql -v job="$id" -v detail="$2" > /dev/null ;;
    esac
  }

  # Phase 382: copies the backup just made to the Azure storage container it asked for, with
  # scripts/backup-offsite.sh. The destination was checked when it was chosen; it is checked again
  # here: names only, and the account must be in BACKUP_OFFSITE_ACCOUNTS on the server.
  copy_offsite() {
    [ -n "$account" ] || return 0
    local reason="" accounts="${BACKUP_OFFSITE_ACCOUNTS-}" allowed="" a
    if ! [[ "$account" =~ ^[a-z0-9]{3,24}$ ]]; then
      reason="The storage account $account is not a storage account name."
    elif ! [[ "$container" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || [[ "$container" == *--* ]]; then
      reason="The container $container is not a container name."
    else
      if [ -z "$accounts" ] && [ -f .env.deploy ]; then
        accounts="$(sed -n 's/^BACKUP_OFFSITE_ACCOUNTS=//p' .env.deploy | tail -n 1 | tr -d "\"' \r")"
      fi
      IFS=':' read -r -a alist <<< "$accounts"
      for a in "${alist[@]}"; do [ "$a" = "$account" ] && allowed=1; done
      [ -n "$allowed" ] || reason="The storage account $account is not in BACKUP_OFFSITE_ACCOUNTS on the server."
    fi
    if [ -n "$reason" ]; then
      offsite FAILED "$reason"
      echo "[backup] off-site copy: $reason" >&2
      return 1
    fi
    offsite RUNNING
    local cerr
    cerr="$(mktemp)"
    if BACKUP_DIR="$dir" BACKUP_STORAGE_ACCOUNT="$account" BACKUP_CONTAINER="$container" COMPOSE="$COMPOSE" bash "$(dirname "$0")/backup-offsite.sh" 2> "$cerr"; then
      offsite DONE ""
      rm -f "$cerr"
    else
      cat "$cerr" >&2
      reason="$(grep -v '^\s*$' "$cerr" | sed 's/^\[offsite\] FAILED: //' | tail -n 3 | tr '\n' ' ' | sed 's/ *$//' | cut -c1-500)"
      rm -f "$cerr"
      offsite FAILED "${reason:-The off-site copy stopped with an error.}"
      return 1
    fi
  }

  # Phase 396: copies the backups to the shared folder the server's owner names in BACKUP_COPY_DIR,
  # with scripts/backup-copy.sh, and keeps the outcome on the backup.
  copy_share() {
    [ -n "$(owner_setting BACKUP_COPY_DIR)" ] || return 0
    local cerr reason
    echo "UPDATE \"BackupJob\" SET \"copyStatus\" = 'RUNNING' WHERE \"id\" = :'job';" | sql -v job="$id" > /dev/null
    cerr="$(mktemp)"
    if BACKUP_DIR="$dir" COMPOSE="$COMPOSE" bash "$(dirname "$0")/backup-copy.sh" 2> "$cerr"; then
      cat "$cerr" >&2; rm -f "$cerr"
      echo "UPDATE \"BackupJob\" SET \"copyStatus\" = 'DONE', \"copyFinishedAt\" = (now() AT TIME ZONE 'UTC') WHERE \"id\" = :'job';" | sql -v job="$id" > /dev/null
    else
      cat "$cerr" >&2
      reason="$(grep -v '^\s*$' "$cerr" | sed 's/^\[copy\] FAILED: //' | tail -n 3 | tr '\n' ' ' | sed 's/ *$//' | cut -c1-500)"
      rm -f "$cerr"
      echo "UPDATE \"BackupJob\" SET \"copyStatus\" = 'FAILED', \"copyFinishedAt\" = (now() AT TIME ZONE 'UTC'), \"copyError\" = :'detail' WHERE \"id\" = :'job';" | sql -v job="$id" -v detail="${reason:-The copy stopped with an error.}" > /dev/null
      return 1
    fi
  }

  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  errors="$(mktemp)"
  # A separate run of this script, so a failed step stops it (set -e does not hold inside an if).
  if BACKUP_DIR="$dir" KEEP_DAYS="$keep" BACKUP_STAMP="$stamp" bash "$0" 2> "$errors"; then
    finish DONE "$stamp"
    rm -f "$errors"
    # Both are tried, whatever the other did.
    missed=0
    copy_share || missed=1
    copy_offsite || missed=1
    [ "$missed" = 0 ] || exit 1
  else
    cat "$errors" >&2
    reason="$(grep -v '^\s*$' "$errors" | tail -n 3 | tr '\n' ' ' | cut -c1-500)"
    rm -f "$errors"
    finish FAILED "${reason:-The backup stopped with an error.}"
    exit 1
  fi
  exit 0
fi

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="${BACKUP_STAMP:-$(date -u +%Y%m%dT%H%M%SZ)}"

mkdir -p "$BACKUP_DIR"
# Phase 413: with BACKUP_PASSPHRASE_FILE the two files are encrypted, and named .gpg. A passphrase
# that is named but cannot be used stops the backup: better none today than one left readable.
if ! backup_passphrase "$BACKUP_DIR"; then
  echo "[backup] $PASSPHRASE_PROBLEM" >&2
  exit 1
fi
gpg=""; encrypted=false
if [ -n "$PASSPHRASE_FILE" ]; then gpg=".gpg"; encrypted=true; fi
db_file="$BACKUP_DIR/db-$STAMP.dump$gpg"
files_file="$BACKUP_DIR/storage-$STAMP.tar.gz$gpg"
sums_file="$BACKUP_DIR/sha256-$STAMP.txt"
# Written under new names of their own first (SEC-35): mktemp never opens a file or a link that is
# already there, and a failed step never looks like a good backup or leaves a partial one behind.
db_tmp=""; files_tmp=""; sums_tmp=""; sealed_tmp=""
trap 'rm -f ${db_tmp:+"$db_tmp"} ${files_tmp:+"$files_tmp"} ${sums_tmp:+"$sums_tmp"} ${sealed_tmp:+"$sealed_tmp"}' EXIT
db_tmp="$(mktemp "$BACKUP_DIR/.db-$STAMP.XXXXXX")"
files_tmp="$(mktemp "$BACKUP_DIR/.storage-$STAMP.XXXXXX")"
sums_tmp="$(mktemp "$BACKUP_DIR/.sha256-$STAMP.XXXXXX")"

echo "[backup] database -> $db_file"
# The pg-boss job queue (schema pgboss) is short-lived state the worker recreates; it is left
# out so a restore never fights its partitioned tables.
$COMPOSE exec -T db pg_dump -U "$DB_USER" -d servicedesk -Fc --no-owner --exclude-schema=pgboss > "$db_tmp"
# Check the dump can be read before calling it done.
$COMPOSE exec -T db pg_restore --list < "$db_tmp" > /dev/null

echo "[backup] attachments -> $files_file"
$COMPOSE exec -T web tar czf - --hard-dereference -C /data storage > "$files_tmp"
# A restore refuses an archive with a link in it, so a backup with one is no backup: better to hear
# of it now than on the day it is needed.
problem="$(archive_problem "$files_tmp")"
if [ -n "$problem" ]; then
  echo "[backup] the attachments cannot be backed up: $problem. Remove it from the storage folder and find out how it got there." >&2
  exit 1
fi

if [ "$encrypted" = true ]; then
  # Each file is encrypted under a new name, read back, and only then takes the place of the plain
  # one, which is removed. The checksums below are those of the encrypted files.
  echo "[backup] encrypting"
  for plain in "$db_tmp" "$files_tmp"; do
    sealed_tmp="$(mktemp "$BACKUP_DIR/.sealed-$STAMP.XXXXXX")"
    if ! seal_backup "$plain" "$sealed_tmp"; then
      echo "[backup] the backup could not be encrypted with the passphrase in $PASSPHRASE_FILE" >&2
      exit 1
    fi
    mv -fT "$sealed_tmp" "$plain"; sealed_tmp=""
  done
fi

# SEC-35: what a restore, the drill and the off-site copy compare the files with.
db_sha="$(file_sha256 "$db_tmp")"
files_sha="$(file_sha256 "$files_tmp")"
printf '%s  %s\n' "$db_sha" "${db_file##*/}" "$files_sha" "${files_file##*/}" > "$sums_tmp"
# -T: a link with the final name is replaced, never followed. The dump goes last: a backup is
# looked for by its dump, so one that is found is complete.
mv -fT "$sums_tmp" "$sums_file"
mv -fT "$files_tmp" "$files_file"
mv -fT "$db_tmp" "$db_file"
echo "[backup] verified $(wc -c < "$db_file") bytes of database dump$([ "$encrypted" = true ] && echo ", encrypted" || true)"

# Recorded in the database, so Setup > System status and its alerts know the newest backup.
# A backup that cannot be recorded is still a good backup: say so and carry on.
db_bytes="$(wc -c < "$db_file" | tr -d ' ')"
files_bytes="$(wc -c < "$files_file" | tr -d ' ')"
# The folder as a full path (links resolved), so the restore drill and the off-site copy find the
# newest backup wherever Setup > Backups put it (Phase 366).
folder_real="$(cd "$BACKUP_DIR" && pwd -P)"
record() {
  echo "$1" | $COMPOSE exec -T db psql -U "$DB_USER" -d servicedesk -v ON_ERROR_STOP=1 -q \
    -v stamp="$STAMP" -v db_bytes="$db_bytes" -v files_bytes="$files_bytes" -v folder="$folder_real" \
    -v db_sha="$db_sha" -v files_sha="$files_sha" -v encrypted="$encrypted" > /dev/null
}
if record "INSERT INTO \"BackupRun\" (\"at\", \"name\", \"dbBytes\", \"filesBytes\", \"folder\", \"dbSha256\", \"filesSha256\", \"encrypted\") VALUES (now() AT TIME ZONE 'UTC', :'stamp', :'db_bytes', :'files_bytes', :'folder', :'db_sha', :'files_sha', :'encrypted');" 2> /dev/null \
  || record "INSERT INTO \"BackupRun\" (\"at\", \"name\", \"dbBytes\", \"filesBytes\", \"folder\", \"dbSha256\", \"filesSha256\") VALUES (now() AT TIME ZONE 'UTC', :'stamp', :'db_bytes', :'files_bytes', :'folder', :'db_sha', :'files_sha');" 2> /dev/null \
  || record "INSERT INTO \"BackupRun\" (\"at\", \"name\", \"dbBytes\", \"filesBytes\", \"folder\") VALUES (now() AT TIME ZONE 'UTC', :'stamp', :'db_bytes', :'files_bytes', :'folder');" 2> /dev/null \
  || record "INSERT INTO \"BackupRun\" (\"at\", \"name\", \"dbBytes\", \"filesBytes\") VALUES (now() AT TIME ZONE 'UTC', :'stamp', :'db_bytes', :'files_bytes');"; then
  # (The other forms: a database from before Phase 413, with no "encrypted" column yet, one from
  # before SEC-35, with no checksum columns, and one from before Phase 366, with no folder column.)
  echo "[backup] recorded in the database"
else
  echo "[backup] warning: the backup could not be recorded in the database; Setup > System status will not see it" >&2
fi

if [[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] && [ "$KEEP_DAYS" -gt 0 ]; then
  # Only this script's own files in the backup folder, and never the two newest of each kind.
  for pattern in 'db-*.dump' 'storage-*.tar.gz' 'db-*.dump.gpg' 'storage-*.tar.gz.gpg' 'sha256-*.txt'; do
    find "$BACKUP_DIR" -maxdepth 1 -type f -name "$pattern" | sort -r | tail -n +3 | while read -r f; do
      if [ -n "$(find "$f" -maxdepth 0 -mtime +"$KEEP_DAYS")" ]; then echo "$f"; rm -f -- "$f"; fi
    done || true
  done
fi
echo "[backup] done"
