#!/usr/bin/env bash
# Phase 396: keeps what recovery to the minute needs, when DB_ARCHIVE=on in .env.deploy. The database
# then writes its log of changes to its archive (the volume "walarchive") as it goes, at least every
# five minutes. This script, run by the backup timer every five minutes (scripts/backup.sh --queue):
#   - makes a full copy of the database there once a day, which the log is replayed onto;
#   - copies both to BACKUP_COPY_DIR/wal, when that is set, so they survive the server (encrypted
#     and named .gpg when BACKUP_PASSPHRASE_FILE is set, Phase 413: open one with gpg --decrypt);
#   - deletes what is older than DB_ARCHIVE_DAYS (default 7) and no longer needed.
# scripts/recover-to.sh uses them.
#
#   scripts/wal.sh          the timer's turn
#   scripts/wal.sh --base   a full copy now, whenever the last one was
set -euo pipefail
umask 077

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
. "$(dirname "$0")/backup-lib.sh"
SUPER="servicedesk"
in_db() { $COMPOSE exec -T db sh -c "$1" < /dev/null | tr -d '\r'; }
fail() { echo "[wal] FAILED: $1" >&2; exit 1; }

[ "$(in_db "psql -U $SUPER -d postgres -Atc \"SHOW archive_mode\"")" = on ] || { echo "[wal] the archive is off (DB_ARCHIVE in .env.deploy)"; exit 0; }
days="$(owner_setting DB_ARCHIVE_DAYS)"; days="${days:-7}"
[[ "$days" =~ ^[0-9]{1,3}$ ]] && [ "$days" -ge 1 ] || fail "DB_ARCHIVE_DAYS must be a number of days from 1."

# The full copy. Its name is the time it began: only what the log holds from then on goes onto it.
fresh="$(in_db "find /wal -maxdepth 1 -name 'base-*.tar.gz' -mmin -1435 | head -n 1")"
if [ -z "$fresh" ] || [ "${1:-}" = "--base" ]; then
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  echo "[wal] full copy base-$stamp"
  # pipefail: a copy that stops half way must not get its name.
  in_db "set -eo pipefail; umask 077; rm -f /wal/.base-*; pg_basebackup -U $SUPER -D - -F t -X fetch -c fast | gzip -1 > /wal/.base-$stamp; gzip -t /wal/.base-$stamp; mv /wal/.base-$stamp /wal/base-$stamp.tar.gz" > /dev/null \
    || fail "the full copy could not be made"
fi

# What is no longer needed: full copies past their days, except the newest of those (the first days
# still kept start from it), and the log from before the oldest copy left. Run in the folder itself.
# $3: what follows .gz in the names: nothing, or .gpg for the encrypted copies (Phase 413).
PRUNE='
cd "$1" || exit 1
x="${3:-}"
newest_old="$(find . -maxdepth 1 -name "base-*.tar.gz$x" -mtime +"$2" | sort | tail -n 1)"
for f in $(find . -maxdepth 1 -name "base-*.tar.gz$x" -mtime +"$2" | sort); do [ "$f" = "$newest_old" ] || rm -f "$f"; done
oldest="$(ls base-*.tar.gz$x 2> /dev/null | sort | head -n 1)"
[ -n "$oldest" ] || exit 0
s="${oldest#base-}"
mark="$(mktemp)"
touch -t "$(echo "$s" | cut -c1-8)$(echo "$s" | cut -c10-13).00" "$mark"
find . -maxdepth 1 -name "0*.gz$x" ! -newer "$mark" -exec rm -f {} +
rm -f "$mark"
'
printf '%s' "$PRUNE" | $COMPOSE exec -T -e TZ=UTC db sh -s -- /wal "$days" || fail "the old part of the archive could not be deleted"

target="$(owner_setting BACKUP_COPY_DIR)"
if [ -n "$target" ]; then
  timeout 10 test -d "$target" || fail "the folder $target is not there or does not answer. Is the share mounted?"
  [ "$(timeout 10 stat -L -c %d "$target")" != "$(stat -L -c %d .)" ] || fail "the folder $target is on the same disk as the server. Is the share mounted?"
  # Phase 413: with a passphrase, what leaves the server is encrypted.
  backup_passphrase "$target" || fail "$PASSPHRASE_PROBLEM"
  x=""; [ -z "$PASSPHRASE_FILE" ] || x=".gpg"
  mkdir -p "$target/wal"
  # Unpacked under another folder first, so a half-copied file never has its real name.
  part="$(mktemp -d "$target/wal/.part-XXXXXX")"
  trap 'rm -rf -- "$part"' EXIT
  missing="$(in_db "ls /wal" | grep -E '^(base-[0-9TZ]+\.tar|[0-9A-F]{24}(\.[0-9A-F]{8}\.backup)?|[0-9A-F]{8}\.history)\.gz$' | while read -r f; do [ -e "$target/wal/$f" ] || [ -e "$target/wal/$f.gpg" ] || echo "$f"; done || true)"
  if [ -n "$missing" ]; then
    printf '%s\n' "$missing" | $COMPOSE exec -T db tar cf - -C /wal -T - | tar xmf - -C "$part" --no-same-owner || fail "the archive could not be copied to $target"
    while read -r f; do
      gzip -t "$part/$f" || fail "$f arrived damaged in $target"
      if [ -n "$x" ]; then
        seal_backup "$part/$f" "$part/$f$x" || fail "$f could not be encrypted"
        # The time of the plain file, which the deleting of old copies goes by.
        touch -r "$part/$f" -- "$part/$f$x" 2> /dev/null || true
        rm -f -- "$part/$f"
      fi
      mv -n -- "$part/$f$x" "$target/wal/$f$x"
    done <<< "$missing"
    echo "[wal] $(printf '%s\n' "$missing" | wc -l) files copied to $target/wal"
  fi
  # Both kinds: copies from before and after the passphrase was set may lie side by side.
  for kind in "" ".gpg"; do
    printf '%s' "$PRUNE" | TZ=UTC sh -s -- "$target/wal" "$days" "$kind" || fail "the old part of the copy could not be deleted"
  done
fi
