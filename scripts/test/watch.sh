# Phase 396: scripts/backup-copy.sh and scripts/watchdog.sh in a throwaway container, with stand-ins
# for docker and curl. /src: the scripts, read only; /share and /share2: other disks. Run by
# src/lib/phase396.int.test.ts, which counts the "ok" lines.
set -uo pipefail
mkdir -p /srv/desk/scripts /srv/desk/backups /st/bin; cd /srv/desk
for f in backup-copy.sh backup-lib.sh db-user.sh watchdog.sh; do tr -d '\r' < "/src/$f" > "scripts/$f"; done
bad=0
ok() { echo "ok $1"; }
no() { echo "NOT OK $1"; echo "--- output:"; cat /st/out; bad=1; }
want() { if eval "$2"; then ok "$1"; else no "$1"; fi; }

# docker: psql answers nothing (no record of the backups) and keeps what it was asked; info names a disk.
cat > /st/bin/docker <<'S'
#!/bin/bash
case "$*" in *info*) echo /; exit 0 ;; *psql*) cat >> /st/sql 2> /dev/null; echo "$*" >> /st/sql; exit 0 ;; esac
S
# curl: the health check answers what /st/health says; a post goes to /st/posts unless /st/down is there.
cat > /st/bin/curl <<'S'
#!/bin/bash
case "$*" in
  *api/health*) printf '%s' "$(cat /st/health)"; echo "$*" >> /st/asked ;;
  *) cat > /st/config; [ ! -e /st/down ] || exit 22; echo "$*" >> /st/posts ;;
esac
S
# df: the share of the disk in use is what /st/used says.
cat > /st/bin/df <<'S'
#!/bin/bash
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/x 100 1 99 %s%% /\n' "$(cat /st/used)"
S
chmod +x /st/bin/*; export PATH="/st/bin:$PATH"; export COMPOSE="docker compose"

# The copy -------------------------------------------------------------------------------------
backup() { # <stamp> <days old>
  echo "dump $1" > "backups/db-$1.dump"; echo "files $1" > "backups/storage-$1.tar.gz"
  (cd backups && sha256sum "db-$1.dump" "storage-$1.tar.gz" > "sha256-$1.txt")
  touch -d "$2 days ago" "backups/db-$1.dump" "backups/storage-$1.tar.gz" "backups/sha256-$1.txt"
}
copy() { bash scripts/backup-copy.sh > /st/out 2>&1; echo $? > /st/code; }
code() { cat /st/code; }
backup 20260101T000000Z 200; backup 20261201T000000Z 20; backup 20261220T000000Z 1
export BACKUP_COPY_DIR=""; copy
want "no folder set" '[ $(code) = 1 ] && grep -q "not set" /st/out'
mkdir /plain; export BACKUP_COPY_DIR=/plain; copy
want "a share that is not mounted is refused" '[ $(code) = 1 ] && grep -q "same disk" /st/out && [ -z "$(ls -A /plain)" ]'
export BACKUP_COPY_DIR=/nowhere; copy
want "a missing folder is refused" '[ $(code) = 1 ] && grep -q "not there" /st/out'
export BACKUP_COPY_DIR=/share; copy
want "the newest backups are copied whole" '[ $(code) = 0 ] && cmp -s backups/db-20261220T000000Z.dump /share/db-20261220T000000Z.dump && cmp -s backups/storage-20261220T000000Z.tar.gz /share/storage-20261220T000000Z.tar.gz && [ -f /share/sha256-20261220T000000Z.txt ]'
want "copies past their days go, the two newest stay" '[ "$(ls /share/db-*.dump | wc -l)" = 2 ] && [ ! -e /share/db-20260101T000000Z.dump ]'
want "copies are for their owner only" '[ -z "$(find /share -type f -perm /077)" ]'
echo kept > /share/db-20261201T000000Z.dump; copy
want "a file already there is not overwritten" '[ $(code) = 0 ] && [ "$(cat /share/db-20261201T000000Z.dump)" = kept ]'
backup 20261221T000000Z 0; echo changed > backups/db-20261221T000000Z.dump; copy
want "a backup that was changed is not copied, and that is told" '[ $(code) = 1 ] && grep -q "left out" /st/out && [ ! -e /share/db-20261221T000000Z.dump ]'
backup 20261221T000000Z 0; copy
want "it is copied once it is right" '[ $(code) = 0 ] && [ -f /share/db-20261221T000000Z.dump ] && [ -z "$(ls -A /share | grep part)" ]'
ln -s /etc/passwd backups/db-20261222T000000Z.dump; copy
want "a link is left alone" '[ $(code) = 0 ] && [ ! -e /share/db-20261222T000000Z.dump ]'
rm backups/db-20261222T000000Z.dump
echo short > /share/storage-20261221T000000Z.tar.gz; copy
want "a copy that is not whole is told" '[ $(code) = 1 ] && grep -q "not whole" /st/out && grep -q "SystemLog" /st/sql'

# The watch from the server ---------------------------------------------------------------------
secret='https://hooks.example/x?sig=very-secret'
printf 'APP_URL="https://desk.example"\nWATCHDOG_URL="%s"\n' "$secret" > .env.deploy
watch() { bash scripts/watchdog.sh "$@" > /st/out 2>&1; echo $? > /st/code; }
posts() { if [ -f /st/posts ]; then wc -l < /st/posts; else echo 0; fi; }
echo 200 > /st/health; echo 40 > /st/used; watch
want "a desk that works: nothing is posted" '[ $(code) = 0 ] && [ "$(posts)" = 0 ] && grep -q "worker=required" /st/asked'
echo 503 > /st/health; watch
want "one bad run is not a problem yet" '[ $(code) = 1 ] && [ "$(posts)" = 0 ]'
watch; watch; watch
want "a problem is posted once" '[ "$(posts)" = 1 ] && grep -q "instead of 200" /st/posts && grep -q Attention /st/posts'
want "the address is not among the arguments or the output" '! grep -q very-secret /st/posts /st/out && grep -q very-secret /st/config'
echo 200 > /st/health; watch; watch
want "its end is posted once" '[ "$(posts)" = 2 ] && grep -q "Resolved" /st/posts'
echo 95 > /st/used; touch /st/down; watch; watch; rm /st/down; watch
want "a full disk; a post that failed is tried again" '[ "$(posts)" = 3 ] && tail -1 /st/posts | grep -q "95% full"'
node -e 'const a = require("fs").readFileSync("/st/posts", "utf8").trim().split("\n").map((l) => JSON.parse(l.slice(l.indexOf("--data-binary ") + 14))); if (a.length !== 3 || a.some((p) => p.type !== "message" || p.attachments[0].content.type !== "AdaptiveCard")) process.exit(1)' > /st/out 2>&1
want "every post is a card Teams can read" '[ '$?' = 0 ]'
echo "" > .env.deploy; watch
want "no address set" '[ $(code) = 2 ]'
exit $bad
