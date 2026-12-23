#!/usr/bin/env bash
# Phase 396: recovery to the minute, for real: a throwaway database set up as docker-compose.prod.yml
# sets it up, rows written at known times, and scripts/recover-to.sh bringing back a time between
# them. Run by src/lib/phase396.int.test.ts, which counts the "ok" lines. Everything it makes is
# named after its own process and removed at the end.
set -uo pipefail
export MSYS_NO_PATHCONV=1
name="sdrec$$"
root="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"; cd "$work"
mkdir scripts backups share
for f in wal.sh recover-to.sh backup-lib.sh; do tr -d '\r' < "$root/scripts/$f" > "scripts/$f"; done
# The db service as production has it, taken from its own file; "web" only holds an attachment.
{ echo "name: $name"; echo "services:"
  tr -d '\r' < "$root/docker-compose.prod.yml" | awk '/^  db:/ { on = 1 } on && /^  # Makes the role/ { exit } on'
  printf '  web:\n    image: node:24-bookworm-slim\n    command: ["sh", "-c", "mkdir -p /data/storage && echo hello > /data/storage/a && sleep infinity"]\n    init: true\n'
  printf 'volumes:\n  pgdata:\n  walarchive:\n'; } > compose.yml
printf 'POSTGRES_PASSWORD="x"\nDB_ARCHIVE="on"\nAPP_TIME_ZONE="Asia/Kolkata"\n' > .env.deploy
export COMPOSE="docker compose --env-file .env.deploy -f compose.yml"
trap '$COMPOSE down -v > /dev/null 2>&1; cd /; rm -rf "$work"' EXIT

ok() { echo "ok $1"; }
no() { echo "NOT OK $1"; cat out 2> /dev/null; exit 1; }
sql() { $COMPOSE exec -T db psql -U servicedesk -d servicedesk -Atc "$1" < /dev/null | tr -d '\r'; }

$COMPOSE up -d > out 2>&1 || no "start"
for _ in $(seq 1 60); do [ "$(sql 'SELECT 1' 2> /dev/null)" = 1 ] && break; sleep 0.5; done
# The image starts a first time to prepare itself: wait for the real one, which archives.
for _ in $(seq 1 60); do [ "$(sql 'SHOW archive_mode' 2> /dev/null)" = on ] && [ "$(sql "SELECT pg_postmaster_start_time() < now() - interval '2 seconds'" 2> /dev/null)" = t ] && break; sleep 0.5; done
sql 'CREATE TABLE "AuditLog" (id int, "createdAt" timestamp)' > /dev/null
sql "INSERT INTO \"AuditLog\" VALUES (1, now())" > /dev/null
bash scripts/wal.sh > out 2>&1 || no "full copy"
$COMPOSE exec -T db sh -c 'ls /wal/base-*.tar.gz' < /dev/null > out 2>&1 && ok "full copy" || no "full copy"
bash scripts/wal.sh > out 2>&1; grep -q "full copy" out && no "once a day" || ok "once a day"
sql "INSERT INTO \"AuditLog\" VALUES (2, now())" > /dev/null
sleep 1.2
between="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
sleep 1.2
sql 'DELETE FROM "AuditLog"' > /dev/null
sql "INSERT INTO \"AuditLog\" VALUES (3, now())" > /dev/null

ids() { docker run --rm -i --entrypoint sh postgres:17-alpine -c 'pg_restore -a -f - ' < "$1" | tr -d '\r' | awk '/^COPY public."AuditLog"/ { on = 1; next } /^\\\./ { on = 0 } on { printf "%s ", $1 }'; }
dump() { ls -1 backups/recovered/db-*.dump | sort | tail -n 1; }
bash scripts/recover-to.sh "$between" > out 2>&1 || no "a minute in the past"
[ "$(ids "$(dump)")" = "1 2 " ] && ok "a minute in the past" || no "a minute in the past"
[ "$(sql 'SELECT string_agg(id::text, $$ $$) FROM "AuditLog"')" = 3 ] && ok "the live database is untouched" || no "the live database is untouched"
(cd backups/recovered && sha256sum -c sha256-*.txt > ../../out 2>&1 && tar tzf storage-*.tar.gz | grep -q storage/a) && ok "with checksums and attachments" || no "with checksums and attachments"
[ -z "$(docker ps -aq --filter "name=sd-recover-")" ] && ok "nothing is left behind" || no "nothing is left behind"

# The copy off the server: here a folder on another disk is only pretended, by the check's own means.
sed -i 's/!= "$(stat -L -c %d .)"/!= "other"/' scripts/wal.sh
sql 'SELECT pg_switch_wal()' > /dev/null; sleep 1.5
BACKUP_COPY_DIR="$work/share" bash scripts/wal.sh > out 2>&1 || no "copied off the server"
ls share/wal/base-*.tar.gz share/wal/0*.gz > out 2>&1 && [ -z "$(ls -A share/wal | grep part)" ] && ok "copied off the server" || no "copied off the server"
$COMPOSE stop db > /dev/null 2>&1
sleep 1
bash scripts/recover-to.sh latest --from "$work/share/wal" > out 2>&1 || no "from the copy, without the server's database"
[ "$(ids "$(dump)")" = "3 " ] && ok "from the copy, without the server's database" || no "from the copy, without the server's database"

bash scripts/recover-to.sh "2020-01-01 10:00" --from "$work/share/wal" > out 2>&1; grep -q "does not go back that far" out && ok "a time before the archive" || no "a time before the archive"
bash scripts/recover-to.sh "2099-01-01 10:00" > out 2>&1; grep -q "still to come" out && ok "a time to come" || no "a time to come"
bash scripts/recover-to.sh "yesterday" > out 2>&1; grep -q "YYYY-MM-DD" out && ok "not a time" || no "not a time"

# Clean-up: with everything 10 days older, only the newest old copy and the log from it on stay.
cd share/wal
b="$(ls base-*.tar.gz)"; cp "$b" base-20200101T000000Z.tar.gz; cp "$b" base-20200105T000000Z.tar.gz
touch -d '2020-01-01' base-20200101T000000Z.tar.gz; touch -d '2020-01-05' base-20200105T000000Z.tar.gz
first="$(ls 0*.gz | head -n 1)"; cp "$first" 000000010000000000000000.gz; touch -d '2020-01-03' 000000010000000000000000.gz
cd "$work"; $COMPOSE start db > /dev/null 2>&1
for _ in $(seq 1 60); do [ "$(sql 'SELECT 1' 2> /dev/null)" = 1 ] && break; sleep 0.5; done
BACKUP_COPY_DIR="$work/share" bash scripts/wal.sh > out 2>&1 || no "clean-up"
ls share/wal > out
[ ! -e share/wal/base-20200101T000000Z.tar.gz ] && [ -e share/wal/base-20200105T000000Z.tar.gz ] && [ ! -e share/wal/000000010000000000000000.gz ] && [ -e "share/wal/$b" ] && [ -e "share/wal/$first" ] && ok "clean-up" || no "clean-up"

# Phase 413: with a passphrase, what leaves the server is encrypted, and a recovery from the copy
# opens it. (Windows gives every file the same rights, so the check of the file's rights is off.)
head -c 48 /dev/urandom | base64 > "$work/pass"; chmod 600 "$work/pass"
export BACKUP_PASSPHRASE_FILE="$work/pass" BACKUP_PASSPHRASE_ANY_MODE=1
mkdir share2
sql "INSERT INTO \"AuditLog\" VALUES (4, now())" > /dev/null
sql 'SELECT pg_switch_wal()' > /dev/null; sleep 1.5
BACKUP_COPY_DIR="$work/share2" bash scripts/wal.sh > out 2>&1 || no "an encrypted copy off the server"
ls share2/wal/base-*.tar.gz.gpg share2/wal/0*.gz.gpg > out 2>&1 && [ -z "$(ls -A share2/wal | grep -v '\.gpg$')" ] && ! gzip -t share2/wal/base-*.tar.gz.gpg 2> /dev/null \
  && ok "an encrypted copy off the server" || no "an encrypted copy off the server"
$COMPOSE stop db > /dev/null 2>&1
sleep 1
bash scripts/recover-to.sh latest --from "$work/share2/wal" > out 2>&1 || no "a recovery opens the encrypted copy"
[ "$(ids "$(dump)")" = "3 4 " ] && ok "a recovery opens the encrypted copy" || no "a recovery opens the encrypted copy"
echo "another passphrase, which is not the right one" > "$work/pass2"
BACKUP_PASSPHRASE_FILE="$work/pass2" bash scripts/recover-to.sh latest --from "$work/share2/wal" > out 2>&1; grep -q "cannot be opened" out && ok "the wrong passphrase opens nothing" || no "the wrong passphrase opens nothing"
BACKUP_PASSPHRASE_FILE="" bash scripts/recover-to.sh latest --from "$work/share2/wal" > out 2>&1; grep -q "is encrypted. Name the file" out && ok "and so does none" || no "and so does none"
[ -z "$(ls -d "${TMPDIR:-/tmp}"/.wal-* 2> /dev/null)" ] && ok "what was opened is removed again" || no "what was opened is removed again"
