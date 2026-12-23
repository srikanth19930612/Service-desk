#!/usr/bin/env bash
# Phase 396: brings the database back as it was at a given minute, for a mistake such as records
# deleted at 14:32, or a server that was lost. Needs DB_ARCHIVE=on beforehand (scripts/wal.sh).
#
#   scripts/recover-to.sh "2026-12-21 14:30"        a time in the desk's zone (APP_TIME_ZONE)
#   scripts/recover-to.sh "2026-12-21T09:00:00Z"    or in UTC
#   scripts/recover-to.sh latest                    as late as the archive goes
#   scripts/recover-to.sh <time> --from /mnt/backups/servicedesk/wal    from the copy off the server
#
# An encrypted copy (Phase 413: files named .gpg) is opened with the passphrase in the file
# BACKUP_PASSPHRASE_FILE names, into BACKUP_TMP (default /tmp), and removed again at the end.
#
# The live desk is not touched. The database is rebuilt in a throwaway container and written as an
# ordinary backup into backups/recovered, together with the attachments as they are now (the desk
# keeps every file under a new name, so those hold the older ones too). The last lines say how to
# look at it, and how to put it in place with scripts/restore.sh.
set -euo pipefail
umask 077
export MSYS_NO_PATHCONV=1

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
. "$(dirname "$0")/backup-lib.sh"
fail() { echo "[recover] $1" >&2; exit 1; }

when="${1:-}"; from=""
if [ "${2:-}" = "--from" ]; then from="${3:-}"; [ -d "$from" ] || fail "The folder ${from:-(none)} is not there."; fi
[ -n "$when" ] || { echo 'usage: scripts/recover-to.sh "<YYYY-MM-DD HH:MM>" | latest [--from <folder>]' >&2; exit 2; }
target=""
if [ "$when" != latest ]; then
  [[ "$when" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}[T\ ][0-9]{2}:[0-9]{2}(:[0-9]{2})?Z?$ ]] || fail "Give the time as \"YYYY-MM-DD HH:MM\"."
  zone="$(owner_setting APP_TIME_ZONE)"; case "$when" in *Z) zone=UTC ;; esac
  epoch="$(TZ="${zone:-UTC}" date -d "${when/T/ }" +%s 2> /dev/null)" || fail "There is no such time: $when."
  [ "$epoch" -le "$(date +%s)" ] || fail "That time is still to come."
  target="$(date -u -d "@$epoch" '+%Y-%m-%d %H:%M:%S+00')"
  before="$(date -u -d "@$epoch" +%Y%m%dT%H%M%SZ)"
else
  before=99999999T999999Z
fi

work="sd-recover-$$"
opened_wal=""
cleanup() { docker rm -fv "$work" > /dev/null 2>&1 || true; [ -z "$opened_wal" ] || rm -rf -- "$opened_wal"; }
trap cleanup EXIT

db="$($COMPOSE ps -q db 2> /dev/null | tr -d '\r' || true)"
image="postgres:17-alpine"
if [ -n "$db" ]; then image="$(docker inspect -f '{{.Image}}' "$db")"; fi
if [ -n "$from" ] && ls "$from"/*.gz.gpg > /dev/null 2>&1; then
  # Phase 413: the copy is encrypted. The full copy this time needs, and the log, are opened into
  # a folder of their own, which the rebuilding then reads in place of the copy.
  backup_passphrase || fail "$PASSPHRASE_PROBLEM"
  [ -n "$PASSPHRASE_FILE" ] || fail "The copy in $from is encrypted. Name the file that holds its passphrase in BACKUP_PASSPHRASE_FILE."
  # shellcheck disable=SC2010
  pick="$(ls "$from" | sed 's/\.gpg$//' | grep -E '^base-[0-9]{8}T[0-9]{6}Z\.tar\.gz$' | sort | awk -v b="base-$before.tar.gz" '$0 < b' | tail -n 1 || true)"
  [ -n "$pick" ] || fail "The archive does not go back that far. Its first full copy: $(ls "$from" | grep '^base-' | sort | head -n 1 || true)"
  opened_wal="$(mktemp -d "${BACKUP_TMP:-${TMPDIR:-/tmp}}/.wal-XXXXXX")"
  echo "[recover] opening the encrypted copy"
  for f in "$from/$pick" "$from/$pick.gpg" "$from"/0*.gz "$from"/0*.gz.gpg; do
    [ -f "$f" ] || continue
    case "$f" in
      *.gpg)
        n="${f##*/}"; n="${n%.gpg}"
        gpg_sealed --decrypt --output "$opened_wal/$n" "$f" 2> /dev/null \
          || fail "${f##*/} cannot be opened: the passphrase is not the one it was made with, or the file was changed." ;;
      *) cp -- "$f" "$opened_wal/" ;;
    esac
  done
  source="$(cd "$opened_wal" && (pwd -W 2> /dev/null || pwd -P))"
elif [ -n "$from" ]; then
  source="$(cd "$from" && (pwd -W 2> /dev/null || pwd -P))"
else
  [ -n "$db" ] || fail "The database is not running. Use the copy off the server: --from <folder>."
  source="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/wal"}}{{.Name}}{{end}}{{end}}' "$db")"
  [ -n "$source" ] || fail "This database keeps no archive (DB_ARCHIVE in .env.deploy)."
  # Whatever is still in the current piece of the log is archived now, so the last minutes are there too.
  last="$($COMPOSE exec -T db psql -U servicedesk -d postgres -Atc 'SELECT pg_walfile_name(pg_switch_wal())' < /dev/null | tr -d '\r')"
  for _ in $(seq 1 30); do $COMPOSE exec -T db test -e "/wal/$last.gz" < /dev/null && break; sleep 1; done
fi

# No network, and a volume of its own that goes with it. /wal is only read.
docker run -d --name "$work" --network none -v "$source:/wal:ro" -v /var/lib/postgresql/data --entrypoint sleep "$image" infinity > /dev/null
in_work() { docker exec -i "$work" sh -c "$1" < /dev/null | tr -d '\r'; }

base="$(in_work "ls /wal" | grep -E '^base-[0-9]{8}T[0-9]{6}Z\.tar\.gz$' | sort | awk -v b="base-$before.tar.gz" '$0 < b' | tail -n 1 || true)"
[ -n "$base" ] || fail "The archive does not go back that far. Its first full copy: $(in_work "ls /wal" | grep '^base-' | sort | head -n 1 || true)"
echo "[recover] from the full copy $base${target:+, up to $target}"
in_work "set -eo pipefail
  D=/var/lib/postgresql/data; W=/var/lib/postgresql/wal
  rm -rf \$D/* ; tar xzf /wal/$base -C \$D
  mkdir -p \$W; find /wal -maxdepth 1 -name '0*.gz' -exec cp {} \$W/ \\;
  rm -f \$D/postgresql.auto.conf \$D/standby.signal; touch \$D/recovery.signal
  chown -R postgres:postgres \$D \$W; chmod 700 \$D" > /dev/null || fail "The full copy could not be unpacked."
in_work "su postgres -c \"postgres -D /var/lib/postgresql/data -c archive_mode=off -c listen_addresses= -c hot_standby=off -c recovery_target_action=promote -c restore_command='gunzip -c /var/lib/postgresql/wal/%f.gz > %p' ${target:+-c recovery_target_time='$target'}\" > /tmp/log 2>&1 &"
done=""
for _ in $(seq 1 600); do
  if [ "$(in_work "psql -U servicedesk -d servicedesk -Atc 'SELECT pg_is_in_recovery()' 2> /dev/null || true")" = f ]; then done=1; break; fi
  if in_work "grep -m 1 'recovery ended before configured recovery target was reached' /tmp/log || true" | grep -q .; then
    fail "The archive ends before that time. The last change in it: $(in_work "grep -o 'last completed transaction was at log time .*' /tmp/log | tail -n 1 | cut -c42- || true"). Use an earlier time, or latest."
  fi
  # A fatal error in the server's log ends it. Not the answers it gives this loop's own question while
  # it is still replaying: "starting up", "not yet accepting connections" and, once it is consistent
  # (hot_standby is off here), "not accepting connections". Every line is read, not only the first,
  # so a real error after one of those is still seen.
  in_work "grep -E 'FATAL|PANIC' /tmp/log | grep -v -E 'starting up|not yet accepting connections|not accepting connections' | head -n 1 || true" | grep . >&2 && fail "The database could not be rebuilt."
  sleep 1
done
[ -n "$done" ] || fail "The database was not ready after ten minutes."
echo "[recover] the last entry in its audit log: $(in_work "psql -U servicedesk -d servicedesk -Atc \"SELECT coalesce(to_char(max(\\\"createdAt\\\"), 'YYYY-MM-DD HH24:MI:SS') || ' UTC', 'none') FROM \\\"AuditLog\\\"\" 2> /dev/null || echo unknown")"

out="./backups/recovered"; mkdir -p "$out"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump="$out/db-$stamp.dump"; files="$out/storage-$stamp.tar.gz"
docker exec "$work" pg_dump -U servicedesk -d servicedesk -Fc --no-owner --exclude-schema=pgboss < /dev/null > "$dump"
docker exec -i "$work" pg_restore --list < "$dump" > /dev/null
if $COMPOSE exec -T web tar czf - --hard-dereference -C /data storage < /dev/null > "$files" 2> /dev/null; then
  (cd "$out" && sha256sum "db-$stamp.dump" "storage-$stamp.tar.gz" > "sha256-$stamp.txt")
else
  rm -f "$files"; files="<the newest storage-*.tar.gz>"
  echo "[recover] the web server is not running: use the attachments of the newest backup" >&2
fi
echo "[recover] done. The live desk has not changed. The database${target:+ as it was at $when} is in $dump."
echo "  To put it in place (what was entered after that time is lost; the present database is kept beside it):"
echo "  scripts/restore.sh $dump $files --yes"
