#!/usr/bin/env bash
# Restore drill (Phase 168): proves a backup made by scripts/backup.sh really restores, without
# touching the live desk. The backup goes into a throwaway copy (docker-compose.drill.yml, project
# servicedesk-drill) that is checked and then removed.
#
#   scripts/restore-drill.sh                     the newest backup in ./backups (or BACKUP_DIR)
#   scripts/restore-drill.sh backups/db-<time>.dump backups/storage-<time>.tar.gz
#
# What it checks: the files are the ones backed up (SHA-256), the database restores in one transaction with no error, migrations bring it to
# this version, every attachment row has its file, the settings key opens the saved passwords and
# keys, and the copy's health check and sign-in page answer. It times the restore (about what a
# real one takes), writes a report beside the backups and records the drill on the live desk
# (Setup > System status), with psql as backup.sh does. Ends with 0 when it passed, 1 when not.
#
# Settings: DRILL_KEY_FILE (default .env.deploy) is where SETTINGS_SECRET_KEY is read from, never
# printed; point it at the copy of the key you keep with the backups to prove that copy works.
# DRILL_RECORD=0 skips the record. PROD_COMPOSE is the live stack, used only to write the record.
set -euo pipefail
umask 077
# Git Bash on Windows would rewrite /data and the like into Windows paths.
export MSYS_NO_PATHCONV=1

KEY_FILE="${DRILL_KEY_FILE:-.env.deploy}"
PROD_COMPOSE="${PROD_COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
# The app's own database role, not the superuser (SEC-34).
. "$(dirname "$0")/db-user.sh" "$PROD_COMPOSE"
# The checks on folders and files the scripts share (SEC-35).
. "$(dirname "$0")/backup-lib.sh"
# Without BACKUP_DIR: the folder of the newest recorded backup (Setup > Backups may have chosen
# another than ./backups, Phase 366), checked as backup.sh checks it.
if [ -z "${BACKUP_DIR:-}" ]; then
  newest_folder="$(recorded_backup_folder "$PROD_COMPOSE")"
  if [ -n "$newest_folder" ]; then
    if check_backup_folder "$newest_folder"; then
      BACKUP_DIR="$FOLDER_REAL"
    elif [ -z "${1:-}" ]; then
      # Never another folder instead: an older backup there would pass for the newest.
      echo "[drill] the newest backup is recorded in a folder that is not used. $FOLDER_PROBLEM Set BACKUP_DIR, or name the two files." >&2
      exit 2
    fi
  fi
fi
BACKUP_DIR="${BACKUP_DIR:-./backups}"
REPORT_DIR="${DRILL_REPORT_DIR:-$BACKUP_DIR}"
RECORD="${DRILL_RECORD:-1}"
PORT=3400

# The drill's own stack, always by these fixed names: nothing here can stop or remove the live one.
drill() { docker compose -p servicedesk-drill -f docker-compose.drill.yml "$@"; }
case "$PROD_COMPOSE" in *drill*) echo "[drill] PROD_COMPOSE must name the live stack, not the drill's" >&2; exit 2 ;; esac

db_file="${1:-}"
files_file="${2:-}"
if [ -z "$db_file" ]; then
  db_file="$(newest_backup "$BACKUP_DIR")"
  [ -n "$db_file" ] || { echo "[drill] no backup in $BACKUP_DIR (run scripts/backup.sh first)" >&2; exit 2; }
fi
stamp="$(backup_stamp "$db_file")"
[ -n "$files_file" ] || files_file="$(storage_of "$db_file")"
[[ "$stamp" =~ ^[A-Za-z0-9._-]{1,80}$ ]] || { echo "[drill] unexpected backup name: $stamp" >&2; exit 2; }
for f in "$db_file" "$files_file"; do [ -s "$f" ] || { echo "[drill] missing or empty: $f" >&2; exit 2; }; done

env_file="$(mktemp)"
sql_file="$(mktemp)"
cleanup() {
  drill down --volumes --remove-orphans > /dev/null 2>&1 || true
  rm -f "$env_file" "$sql_file" ${report_tmp:+"$report_tmp"} "${opened[@]}"
}
opened=()
trap cleanup EXIT

# The copy's settings: its own database passwords, this machine's address, and the settings key.
read_key() { [ -f "$KEY_FILE" ] && grep -E "^$1=" "$KEY_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true; }
random_password() { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24; }
db_password="$(random_password)"
app_password="$(random_password)"
key="$(read_key SETTINGS_SECRET_KEY)"
zone="$(read_key APP_TIME_ZONE)"
key_given=1
if [ -z "$key" ]; then
  # Production will not start without a key: the copy gets a made-up one, and the report says so.
  key="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
  key_given=0
  echo "[drill] no SETTINGS_SECRET_KEY in $KEY_FILE: saved passwords cannot be opened" >&2
fi
{
  echo "DATABASE_URL=postgresql://servicedesk_app:$app_password@db:5432/servicedesk?schema=public"
  echo "APP_URL=http://localhost:$PORT"
  echo "TRUSTED_PROXY_COUNT=0"
  echo "SETTINGS_SECRET_KEY=$key"
  if [ -n "$zone" ]; then echo "APP_TIME_ZONE=$zone"; echo "TZ=$zone"; fi
} > "$env_file"
export DRILL_ENV_FILE="$env_file" DRILL_DB_PASSWORD="$db_password"
# Git Bash on Windows: Docker needs the file's Windows path.
if command -v cygpath > /dev/null 2>&1; then DRILL_ENV_FILE="$(cygpath -w "$env_file")"; fi

report="$REPORT_DIR/drill-$stamp-$(date -u +%Y%m%dT%H%M%SZ).md"
mkdir -p "$REPORT_DIR"
# Written under a new name of its own, then renamed: a link with the report's name is replaced,
# never written through (SEC-35).
report_tmp="$(mktemp "$REPORT_DIR/.drill-$stamp.XXXXXX")"
keep_report() { mv -fT "$report_tmp" "$report"; report_tmp=""; }
db_bytes="$(wc -c < "$db_file" | tr -d ' ')"
files_bytes="$(wc -c < "$files_file" | tr -d ' ')"

# A failure before the copy can check itself: a short report and a failed record.
fail() {
  local step="$1" secs=$(( $(date +%s) - ${t0:-$(date +%s)} ))
  # Quotes doubled for SQL ("the copy's web server").
  local sql_step="${step//\'/\'\'}"
  printf '# Restore drill, %s\n\nBackup `%s`.\n\n**Failed** at: %s\n\nSee the output above for the error.\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stamp" "$step" > "$report_tmp"
  keep_report
  printf 'INSERT INTO "RestoreDrill" ("backupName", "ok", "seconds", "summary") VALUES (%s, false, %d, %s);\n' "'$stamp'" "$secs" "'Failed: $sql_step.'" > "$sql_file"
  record
  echo "[drill] FAILED: $step. Report: $report" >&2
  exit 1
}
record() {
  [ "$RECORD" = "1" ] || return 0
  if $PROD_COMPOSE exec -T db psql -U "$DB_USER" -d servicedesk -v ON_ERROR_STOP=1 -q < "$sql_file" > /dev/null; then
    echo "[drill] recorded on the live desk (Setup > System status)"
  else
    echo "[drill] warning: the drill could not be recorded on the live desk" >&2
  fi
}

echo "[drill] backup $stamp: checking the files"
drill down --volumes --remove-orphans > /dev/null 2>&1 || true
for f in "$db_file" "$files_file"; do
  check_checksum "$PROD_COMPOSE" "$f" || { echo "[drill] $CHECKSUM_PROBLEM" >&2; fail "comparing the backup with its checksums"; }
  if [ "$CHECKSUM_FOUND" = "0" ]; then echo "[drill] note: no checksum is recorded for ${f##*/}" >&2; fi
done
# Phase 413: an encrypted backup is opened with the passphrase, as a restore would open it. The
# drill then proves the passphrase on this server is the one the backup was made with.
encrypted=0
for which in db files; do
  if [ "$which" = db ]; then f="$db_file"; else f="$files_file"; fi
  open_backup "$f" || { echo "[drill] $OPEN_PROBLEM" >&2; fail "opening the encrypted backup with the passphrase"; }
  if [ "$OPENED_COPY" = 1 ]; then opened+=("$OPENED"); encrypted=1; fi
  if [ "$which" = db ]; then db_file="$OPENED"; else files_file="$OPENED"; fi
done
[ "$encrypted" = 0 ] || echo "[drill] the backup is encrypted: opened with the passphrase"
gzip -t "$files_file" || fail "the attachments archive is damaged"
problem="$(archive_problem "$files_file")"
[ -z "$problem" ] || { echo "[drill] the attachments archive is refused: $problem" >&2; fail "checking what the attachments archive holds"; }
# Read from standard input: given a name like C:/backups/..., tar would take "C:" for a remote host.
archive_list="$(tar tzf - < "$files_file")" || fail "the attachments archive cannot be listed"
archive_files="$(printf '%s' "$archive_list" | grep -c '[^/]$' || true)"
drill up -d --wait db > /dev/null 2>&1 || fail "the copy's database did not start"
drill exec -T db pg_restore --list < "$db_file" > /dev/null || fail "the database dump cannot be read"
# As on the live desk (SEC-34): the backup is read, migrated and served as the app's own role.
drill run --rm db-role > /dev/null || fail "making the app's database role"

t0=$(date +%s)
echo "[drill] restoring the database into the copy"
drill exec -T db pg_restore -U servicedesk_app -d servicedesk --no-owner --exit-on-error --single-transaction < "$db_file" || fail "restoring the database"
echo "[drill] restoring the attachments"
drill run --rm --no-deps -T --entrypoint sh web -c 'tar xzf - -C /data' < "$files_file" || fail "restoring the attachments"
t1=$(date +%s)
echo "[drill] migrating the copy to this version"
drill run --rm migrate > /dev/null || fail "migrating the restored database"
t2=$(date +%s)
echo "[drill] starting the copy's web server (no worker)"
drill up -d web > /dev/null 2>&1 || fail "starting the copy's web server"
health=false
# The shell discards the bodies (curl's own -o /dev/null fails under Git Bash on Windows).
for _ in $(seq 1 60); do
  if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then health=true; break; fi
  sleep 3
done
t3=$(date +%s)
login=false
[ "$(curl -s -w '\n%{http_code}' --max-time 30 "http://127.0.0.1:$PORT/login" 2> /dev/null | tail -n 1)" = "200" ] && login=true
[ "$health" = true ] || fail "the copy's web server did not answer"

steps="$(printf '{"backupName":"%s","dbBytes":%d,"filesBytes":%d,"archiveFiles":%d,"restoreSeconds":%d,"migrateSeconds":%d,"startSeconds":%d,"totalSeconds":%d,"healthOk":%s,"loginOk":%s}' \
  "$stamp" "$db_bytes" "$files_bytes" "$archive_files" $((t1 - t0)) $((t2 - t1)) $((t3 - t2)) $((t3 - t0)) "$health" "$login")"
echo "[drill] checking the copy"
status=0
drill exec -T -e DRILL_STEPS="$steps" -e DRILL_KEY_GIVEN="$key_given" web node_modules/.bin/tsx src/lib/drill/cli.ts report > "$report_tmp" || status=$?
[ "$status" -le 1 ] || fail "checking the copy"
keep_report
drill exec -T -e DRILL_STEPS="$steps" -e DRILL_KEY_GIVEN="$key_given" web node_modules/.bin/tsx src/lib/drill/cli.ts record > "$sql_file" || true
record
sed -n '5p' "$report"
echo "[drill] report: $report"
exit "$status"
