#!/usr/bin/env bash
# Phase 396: copies the backups to a folder on another machine: a share (SMB or NFS) or a second
# disk the server's owner has mounted. The backup timer runs it after each backup it makes when
# BACKUP_COPY_DIR is set in .env.deploy; run by hand, it copies whatever is missing there.
#
#   BACKUP_COPY_DIR=/mnt/backups/servicedesk scripts/backup-copy.sh
#
# - It refuses a folder on the same disk as the backups. That is what an unmounted share looks like:
#   an ordinary, empty folder, which would quietly fill with copies that go down with the server.
# - Each file is copied under another name, read back and compared with the original, and only then
#   given its own name. A file already there is never overwritten.
# - Copies older than BACKUP_COPY_KEEP_DAYS (default 90) go, never the two newest. 0 keeps them all.
#
# Settings: BACKUP_COPY_DIR, BACKUP_COPY_KEEP_DAYS, BACKUP_DIR (default: the newest backup's folder),
# COPY_RECORD=0 to leave no System log entry. Ends with 0 when the newest backup is there whole.
set -euo pipefail
umask 077

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
. "$(dirname "$0")/db-user.sh" "$COMPOSE"
. "$(dirname "$0")/backup-lib.sh"

record() {
  [ "${COPY_RECORD:-1}" = "1" ] || return 0
  echo "INSERT INTO \"SystemLog\" (\"id\", \"message\", \"module\", \"subModule\", \"action\", \"type\", \"createdAt\") VALUES (gen_random_uuid()::text, :'message', 'Admin', 'System status', 'Backup', :'type', now() AT TIME ZONE 'UTC');" \
    | $COMPOSE exec -T db psql -U "$DB_USER" -d servicedesk -v ON_ERROR_STOP=1 -q -v type="$1" -v message="$(printf '%s' "$2" | cut -c1-500)" > /dev/null 2>&1 \
    || echo "[copy] warning: the outcome could not be written to the System log" >&2
}
fail() {
  echo "[copy] FAILED: $1" >&2
  record ERROR "Copy of the backups to the shared folder failed: $1"
  exit 1
}

target="$(owner_setting BACKUP_COPY_DIR)"
[ -n "$target" ] || fail "BACKUP_COPY_DIR is not set."
[[ "$target" =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "BACKUP_COPY_DIR must be a plain full path."
keep="$(owner_setting BACKUP_COPY_KEEP_DAYS)"; keep="${keep:-90}"
[[ "$keep" =~ ^[0-9]{1,4}$ ]] || fail "BACKUP_COPY_KEEP_DAYS must be a whole number of days."

if [ -z "${BACKUP_DIR:-}" ]; then
  recorded="$(recorded_backup_folder "$COMPOSE")"
  if [ -n "$recorded" ]; then
    check_backup_folder "$recorded" || fail "$FOLDER_PROBLEM"
    BACKUP_DIR="$FOLDER_REAL"
  fi
fi
BACKUP_DIR="${BACKUP_DIR:-./backups}"
newest="$(newest_backup "$BACKUP_DIR")"
[ -n "$newest" ] || fail "There is no backup in $BACKUP_DIR."

# A share whose other end is gone can hang for ever: ten seconds are enough to know it is there.
timeout 10 test -d "$target" || fail "The folder $target is not there or does not answer. Is the share mounted?"
disk() { timeout 10 stat -L -c %d "$1"; }
here="$(disk "$BACKUP_DIR")"; there="$(disk "$target")" || fail "The folder $target does not answer."
if [ "$here" = "$there" ]; then fail "The folder $target is on the same disk as the backups. Is the share mounted?"; fi

part=""
trap '[ -z "$part" ] || rm -f -- "$part"' EXIT
copied=0
# The dump goes last of its backup: a backup is looked for by its dump, so one found there is whole.
for file in "$BACKUP_DIR"/sha256-*.txt "$BACKUP_DIR"/storage-*.tar.gz "$BACKUP_DIR"/storage-*.tar.gz.gpg "$BACKUP_DIR"/db-*.dump "$BACKUP_DIR"/db-*.dump.gpg; do
  backup_file "$file" || continue
  name="${file##*/}"
  [ ! -e "$target/$name" ] || continue
  if ! check_checksum "$COMPOSE" "$file"; then
    echo "[copy] left out: $CHECKSUM_PROBLEM" >&2
    continue
  fi
  part="$target/.part-$name"
  cp -f -- "$file" "$part" || fail "$name could not be copied to $target."
  # Kept for the retention below; a share that cannot keep times gives the copy today's.
  touch -r "$file" -- "$part" 2> /dev/null || true
  [ "$(file_sha256 "$file")" = "$(file_sha256 "$part")" ] || fail "$name arrived changed in $target."
  mv -n -- "$part" "$target/$name" || fail "$name could not be given its name in $target."
  part=""
  copied=$((copied + 1))
  echo "[copy] $name"
done

stamp="$(backup_stamp "$newest")"
files="$(storage_of "$newest")"
for name in "${newest##*/}" "${files##*/}"; do
  [ -f "$target/$name" ] || fail "$name is not in $target."
  [ "$(wc -c < "$BACKUP_DIR/$name")" = "$(wc -c < "$target/$name")" ] || fail "$name in $target is not whole."
done

if [ "$keep" -gt 0 ]; then
  for pattern in 'db-*.dump' 'storage-*.tar.gz' 'db-*.dump.gpg' 'storage-*.tar.gz.gpg' 'sha256-*.txt'; do
    find "$target" -maxdepth 1 -type f -name "$pattern" | sort -r | tail -n +3 | while read -r f; do
      if [ -n "$(find "$f" -maxdepth 0 -mtime +"$keep")" ]; then echo "[copy] older than $keep days: ${f##*/}"; rm -f -- "$f"; fi
    done || true
  done
fi
echo "[copy] backup $stamp is in $target ($copied files copied)"
record INFO "Copy of the backups: backup $stamp is in the shared folder ($copied files copied)."
