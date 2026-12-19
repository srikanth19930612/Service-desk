#!/usr/bin/env bash
# SEC-37: how long the server's backup timer keeps backups, tried in a throwaway Linux container with
# a stand-in for docker compose. Run by src/lib/security-sec37.int.test.ts; never on a server.
# Prints "ok <case>" or "not ok <case>" for each.
set -u
[ -f /.dockerenv ] || { echo "only inside a container" >&2; exit 2; }
IN="${1:-/in}"
W=/srv/w; S=$W/scripts; D=$W/desk; B=$D/backups
mkdir -p $W/bin $S
for f in "$IN"/*.sh; do tr -d '\r' < "$f" > "$S/${f##*/}"; done
cat > $W/bin/compose <<'STUB'
#!/usr/bin/env bash
W=/srv/w
case "$*" in
  "exec -T db psql "*)
    sql="$(cat)"
    case "$sql" in
      *"SELECT rolname"*) echo servicedesk_app ;;
      *'RETURNING "id"'*) cat $W/db.job 2> /dev/null; rm -f $W/db.job ;;
    esac ;;
  "exec -T db pg_dump "*) echo "the database" ;;
  "exec -T db pg_restore "*) cat > /dev/null ;;
  "exec -T web tar "*) shift 3; exec "$@" ;;
esac
STUB
cat > $W/bin/az <<'STUB'
#!/usr/bin/env bash
case "$*" in
  "storage container show"*) cat /srv/w/policy 2> /dev/null ;;
  "storage blob list"*) for f in /srv/w/blobs/*; do [ -f "$f" ] && printf '%s\t%s\n' "${f##*/}" "$(wc -c < "$f" | tr -d ' ')"; done; exit 0 ;;
  "storage blob upload"*) prev=""; for a in "$@"; do [ "$prev" = --name ] && n="$a"; [ "$prev" = --file ] && f="$a"; prev="$a"; done; cat "$f" > "/srv/w/blobs/$n" ;;
esac
STUB
chmod +x $W/bin/*
export PATH="$W/bin:$PATH" COMPOSE=compose

# Backups 1, 3, 6, 9, 20 and 40 days old (with the new one, the two newest are always kept).
fresh() {
  rm -rf $D $W/db.job $W/blobs $W/policy /data/storage; mkdir -p $B $W/blobs /data/storage; echo x > /data/storage/aa; cd $D || exit 1
  unset BACKUP_MIN_KEEP_DAYS KEEP_DAYS
  for d in 01 03 06 09 20 40; do f="$B/db-$(date -u -d "$((10#$d)) days ago" +%Y%m%d)T000000Z.dump"; echo $d > $f; touch -d "$((10#$d)) days ago" $f; done
}
left() { cat $B/db-*.dump | grep -v "the database" | sort | tr '\n' ' '; }
queue() { echo "7|$1|||" > $W/db.job; bash $S/backup.sh --queue > $W/out 2>&1; }
check() { if [ "$2" = "$3" ]; then echo "ok $1"; else echo "not ok $1: kept '$2', expected '$3'"; sed 's/^/#   /' $W/out | tail -n 5; fi; }

fresh; queue 1
check "asked to keep one day, the timer keeps a week" "$(left)" "01 03 06 "
fresh; queue 15
check "asked to keep more, it does" "$(left)" "01 03 06 09 "
fresh; export BACKUP_MIN_KEEP_DAYS=30; queue 1
check "the server's owner can ask for more" "$(left)" "01 03 06 09 20 "
fresh; printf 'BACKUP_MIN_KEEP_DAYS="30"\r\n' > .env.deploy; queue 1
check "also in .env.deploy" "$(left)" "01 03 06 09 20 "
fresh; export BACKUP_MIN_KEEP_DAYS=2; queue 1
check "or for fewer" "$(left)" "01 "
fresh; export BACKUP_MIN_KEEP_DAYS=none; queue 1
check "a setting that cannot be read counts as a week" "$(left)" "01 03 06 "
fresh; KEEP_DAYS=2 bash $S/backup.sh > $W/out 2>&1
check "the owner's own command keeps what it says" "$(left)" "01 "

offsite() { find $B -type f -delete; BACKUP_DIR=$B bash $S/backup.sh > /dev/null 2>&1; BACKUP_DIR=$B BACKUP_STORAGE_ACCOUNT=acc bash $S/backup-offsite.sh > $W/out 2>&1; echo "$? $(grep -c 'no retention policy' $W/out) $(ls $W/blobs | wc -l)"; }
fresh; echo false > $W/policy
check "the off-site copy is made, and says the container has no retention policy" "$(offsite)" "0 1 3"
fresh; echo true > $W/policy
check "and says nothing when it has one" "$(offsite)" "0 0 3"
