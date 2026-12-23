#!/usr/bin/env bash
# Restores a backup made by scripts/backup.sh into the production stack. This REPLACES the
# current database and attachments, so it asks for --yes.
#
#   scripts/restore.sh backups/db-20261018T021500Z.dump backups/storage-20261018T021500Z.tar.gz --yes
#
# An encrypted backup (Phase 413: db-<time>.dump.gpg, storage-<time>.tar.gz.gpg) is opened with the
# passphrase in the file BACKUP_PASSPHRASE_FILE names. On a new server, put your copy of the
# passphrase in a file only you can read and name it there. BACKUP_TMP is where the opened copies
# go while the restore runs (default /tmp): it needs room for both.
#
# How it stays safe:
# - The files are compared with the SHA-256 recorded when the backup was made, and the attachments
#   may hold only files and folders (SEC-35). A backup made before checksums only gives a warning.
#   SKIP_CHECKSUM=1 restores one that differs; only when you know why it does.
# - The backup is restored into a new, empty database first. If that fails, nothing has
#   changed and the app keeps running.
# - Only then are the web server and worker stopped and the databases swapped by renaming.
#   The previous database is kept as servicedesk_old_<time>; drop it once you are happy.
# - Restoring into an empty database means the result holds exactly what the backup holds,
#   so migrations bring an older backup up to date when the stack starts again.
# - The backup is read as the app's own database role (SEC-34), so a backup that was tampered with
#   can do no more than the app itself. The superuser only makes, renames and drops databases.
set -euo pipefail

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
db_file="${1:-}"
files_file="${2:-}"
confirm="${3:-}"
LIVE="servicedesk"
STAGING="servicedesk_restore"
# Lower case: Postgres folds unquoted names, and the printed name must match.
APP_ROLE="servicedesk_app"
OLD="servicedesk_old_$(date -u +%Y%m%d_%H%M%S)"

if [ -z "$db_file" ] || [ -z "$files_file" ]; then
  echo "usage: scripts/restore.sh <db-*.dump[.gpg]> <storage-*.tar.gz[.gpg]> --yes" >&2
  exit 2
fi
for f in "$db_file" "$files_file"; do
  [ -s "$f" ] || { echo "[restore] missing or empty: $f" >&2; exit 2; }
done
if [ "$confirm" != "--yes" ]; then
  echo "[restore] This replaces the current database and attachments with the backup." >&2
  echo "[restore] Run again with --yes as the third argument to go ahead." >&2
  exit 2
fi

psql_admin() { $COMPOSE exec -T db psql -U servicedesk -d postgres -v ON_ERROR_STOP=1 -tAq "$@"; }

# Refuse a damaged or changed backup before touching anything.
. "$(dirname "$0")/db-user.sh" "$COMPOSE"
. "$(dirname "$0")/backup-lib.sh"
for f in "$db_file" "$files_file"; do
  if ! check_checksum "$COMPOSE" "$f"; then
    echo "[restore] $CHECKSUM_PROBLEM." >&2
    if [ "${SKIP_CHECKSUM:-}" != "1" ]; then echo "[restore] Nothing has changed. Use another copy of this backup, or another backup." >&2; exit 2; fi
    echo "[restore] SKIP_CHECKSUM=1: going on all the same" >&2
  elif [ "$CHECKSUM_FOUND" = "0" ]; then
    echo "[restore] note: no checksum is recorded for ${f##*/}, so it cannot be compared with what was backed up" >&2
  fi
done
# Phase 413: an encrypted backup is opened only now, after its checksums matched; the opened copies
# are removed when the script ends, whichever way it ends.
opened=()
trap 'rm -f -- "${opened[@]}"' EXIT
for which in db files; do
  if [ "$which" = db ]; then f="$db_file"; else f="$files_file"; fi
  if ! open_backup "$f"; then echo "[restore] $OPEN_PROBLEM Nothing has changed." >&2; exit 2; fi
  [ "$OPENED_COPY" = 0 ] || opened+=("$OPENED")
  if [ "$which" = db ]; then db_file="$OPENED"; else files_file="$OPENED"; fi
done
$COMPOSE exec -T db pg_restore --list < "$db_file" > /dev/null
gzip -t "$files_file"
problem="$(archive_problem "$files_file")"
if [ -n "$problem" ]; then
  echo "[restore] the attachments archive is refused: $problem. Nothing has changed." >&2
  exit 2
fi
if [ "$(psql_admin -c "SELECT rolname FROM pg_roles WHERE rolname = '$APP_ROLE' AND NOT rolsuper;" | tr -d '\r')" != "$APP_ROLE" ]; then
  echo "[restore] the database has no $APP_ROLE role yet. Make it with: $COMPOSE run --rm db-role" >&2
  exit 2
fi

echo "[restore] restoring into a new database ($STAGING)"
# A staging database left over from an earlier failed attempt is ours to replace.
psql_admin -c "DROP DATABASE IF EXISTS $STAGING;"
psql_admin -c "CREATE DATABASE $STAGING OWNER $APP_ROLE;"
trap 'echo "[restore] FAILED before the swap: the live data is unchanged" >&2; psql_admin -c "DROP DATABASE IF EXISTS $STAGING;" || true' ERR
$COMPOSE exec -T db pg_restore -U "$APP_ROLE" -d "$STAGING" --no-owner --exit-on-error --single-transaction < "$db_file"

echo "[restore] stopping web and worker"
$COMPOSE stop web worker
trap 'echo "[restore] FAILED: check the databases with: $COMPOSE exec db psql -U servicedesk -d postgres -c \"\\l\"" >&2; $COMPOSE up -d' ERR

echo "[restore] swapping databases (the previous one is kept as $OLD)"
psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$LIVE' AND pid <> pg_backend_pid();" > /dev/null
psql_admin -1 -c "ALTER DATABASE $LIVE RENAME TO $OLD;" -c "ALTER DATABASE $STAGING RENAME TO $LIVE;"

echo "[restore] attachments"
# A one-off container with the storage volume; the old files are replaced by the backup's.
$COMPOSE run --rm --no-deps -T --entrypoint sh web -c 'find /data/storage -mindepth 1 -delete && tar xzf - -C /data' < "$files_file"

echo "[restore] starting the stack (migrations run first)"
$COMPOSE up -d
echo "[restore] done. The previous database is kept as $OLD. When you no longer need it:"
echo "  $COMPOSE exec db psql -U servicedesk -d postgres -c 'DROP DATABASE $OLD;'"
