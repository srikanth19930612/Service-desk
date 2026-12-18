#!/usr/bin/env bash
# SEC-35: tries the backup scripts in a throwaway Linux container, with stand-ins for docker compose
# and the Azure CLI. Run by src/lib/security-sec35.int.test.ts; never on a server: it writes under /srv.
#   docker run --rm --network none -v <scripts>:/in:ro node:24-bookworm-slim bash /in/test/sec35.sh /in
# Prints "ok <case>" or "not ok <case>" for each.
set -u
[ -f /.dockerenv ] || { echo "only inside a container" >&2; exit 2; }
IN="${1:-/in}"
W=/srv/w; S=$W/scripts; D=$W/desk; B=$D/backups
mkdir -p $W/bin $S /data
for f in "$IN"/*.sh; do tr -d '\r' < "$f" > "$S/${f##*/}"; done

cat > $W/bin/compose <<'STUB'
#!/usr/bin/env bash
W=/srv/w
echo "$*" >> $W/calls
case "$*" in
  "exec -T db psql "*)
    sql=""; prev=""; for a in "$@"; do [ "$prev" = "-c" ] && sql="$sql$a"; prev="$a"; done
    [ -n "$sql" ] || sql="$(cat)"
    echo "$sql" >> $W/sql
    case "$sql" in
      *"SELECT rolname"*) echo servicedesk_app ;;
      *'RETURNING "id"'*) cat $W/db.job 2> /dev/null; rm -f $W/db.job ;;
      *'SELECT "folder"'*) cat $W/db.folder 2> /dev/null ;;
      *'SELECT "dbSha256"'*) cat $W/db.dbsha 2> /dev/null ;;
      *'SELECT "filesSha256"'*) cat $W/db.filessha 2> /dev/null ;;
    esac; exit 0 ;;
  "exec -T db pg_dump "*) echo "the database" ;;
  "exec -T db pg_restore "*) cat > /dev/null ;;
  "exec -T web tar "*) shift 3; exec "$@" ;;
  *" web -c "*) cat > /dev/null ;;
esac
STUB
cat > $W/bin/az <<'STUB'
#!/usr/bin/env bash
W=/srv/w; name=""; file=""; prev=""
for a in "$@"; do [ "$prev" = --name ] && name="$a"; [ "$prev" = --file ] && file="$a"; prev="$a"; done
case "$*" in
  "storage blob list"*) for f in $W/blobs/*; do [ -f "$f" ] && printf '%s\t%s\n' "${f##*/}" "$(wc -c < "$f" | tr -d ' ')"; done; exit 0 ;;
  "storage blob upload"*) cat "$file" > "$W/blobs/$name" ;;
esac
STUB
chmod +x $W/bin/*
export PATH="$W/bin:$PATH" COMPOSE=compose PROD_COMPOSE=compose BACKUP_STORAGE_ACCOUNT=acc

fresh() {
  rm -rf $D $W/blobs $W/db.* $W/calls $W/sql $W/nas $W/elsewhere /data/storage
  mkdir -p $B $W/blobs /data/storage/2026/01; echo "an attachment" > /data/storage/2026/01/aa; : > $W/sql; : > $W/calls
  echo "secret of the server" > $W/victim; cd $D || exit 1; unset BACKUP_DIR BACKUP_FOLDERS SKIP_CHECKSUM
}
T1=20260101T000000Z
make_backup() { BACKUP_DIR="${1:-$B}" BACKUP_STAMP="${2:-$T1}" bash $S/backup.sh > $W/out 2>&1; }
run() { bash "$S/$@" > $W/out 2>&1; }
victim_safe() { [ "$(cat $W/victim)" = "secret of the server" ]; }
untouched() { ! grep -q "CREATE DATABASE" $W/sql && ! grep -q "^stop\|^up" $W/calls; }
check() { local name="$1"; shift; if "$@"; then echo "ok $name"; else echo "not ok $name"; sed 's/^/#   /' $W/out | tail -n 5; fi; }
sha() { sha256sum < "$1" | cut -c1-64; }
db=$B/db-$T1.dump; files=$B/storage-$T1.tar.gz; sums=$B/sha256-$T1.txt

# --- making a backup
fresh; make_backup; code=$?
t() { [ $code = 0 ] && [ -s $db ] && [ -s $files ] && (cd $B && sha256sum -c --quiet sha256-$T1.txt) && [ "$(ls -A $B | wc -l)" = 3 ] \
  && grep -q "db_sha=$(sha $db)" $W/calls && grep -q "files_sha=$(sha $files)" $W/calls; }
check "a backup records the SHA-256 of both files, beside them and in the database" t

fresh; ln -s $W/victim $db.part; ln -s $W/victim $files.part; mkdir $W/elsewhere; ln -s $W/elsewhere $db; test -L $db.part || exit 3; make_backup
t() { victim_safe && [ -z "$(ls -A $W/elsewhere)" ]; }
check "a planted link is not written through" t

fresh; ln -s $W/victim $B/.timer.lock; run backup.sh --queue
check "the timer's lock does not empty the file a link points at" victim_safe

fresh; ln -s $W/victim /data/storage/2026/01/bb; make_backup; code=$?
t() { [ $code != 0 ] && [ ! -e $db ] && grep -q "2026/01/bb" $W/out && [ -z "$(ls -A $B)" ]; }
check "a link in the attachments stops the backup and says which" t

fresh; ln /data/storage/2026/01/aa /data/storage/2026/01/cc; make_backup; code=$?
check "two names for one file are backed up as two files" [ $code = 0 ]

# --- the folder named in the database
job() { echo "7|14|||$1" > $W/db.job; }
fresh; export BACKUP_FOLDERS=$W/nas; job $W/nas/daily; run backup.sh --queue; code=$?
t() { [ $code = 0 ] && ls $W/nas/daily/db-*.dump > /dev/null; }
check "the timer uses a folder the server allows" t
fresh; export BACKUP_FOLDERS=$W/nas; mkdir -p $W/nas $W/elsewhere; ln -s $W/elsewhere $W/nas/out; job $W/nas/out; run backup.sh --queue; code=$?
t() { [ $code != 0 ] && grep -q "leads outside" $W/out && [ -z "$(ls -A $W/elsewhere)" ]; }
check "the timer refuses a link that leads out of it" t

fresh; make_backup $W/elsewhere; echo $W/elsewhere > $W/db.folder; run backup-offsite.sh; code=$?
t() { [ $code != 0 ] && [ -z "$(ls -A $W/blobs)" ] && grep -q "not inside one of BACKUP_FOLDERS" $W/out; }
check "the off-site copy refuses a folder the server does not allow" t
fresh; make_backup $W/elsewhere; echo $W/elsewhere > $W/db.folder; run restore-drill.sh; code=$?
t() { [ $code = 2 ] && ! grep -q "checking the files" $W/out && grep -q "not inside one of BACKUP_FOLDERS" $W/out; }
check "the drill refuses it too" t
fresh; export BACKUP_FOLDERS=$W/nas; make_backup $W/nas; echo $W/nas > $W/db.folder; run backup-offsite.sh; code=$?
t() { [ $code = 0 ] && [ "$(ls $W/blobs | wc -l)" = 3 ]; }
check "the off-site copy uses one it allows, checksums included" t
fresh; make_backup; echo $B > $W/db.folder; run backup-offsite.sh; code=$?
t() { [ $code = 0 ] && [ -s $W/blobs/db-$T1.dump ]; }
check "the installation's own backups folder is always allowed" t

# --- the off-site copy
fresh; make_backup; ln -s $W/victim $B/db-zz.dump; ln -s $W/victim $B/storage-zz.tar.gz; run backup-offsite.sh; code=$?
t() { [ $code = 0 ] && ! grep -rq "secret of the server" $W/blobs && [ -s $W/blobs/db-$T1.dump ]; }
check "the off-site copy does not upload what a link points at" t
fresh; make_backup; echo changed >> $db; run backup-offsite.sh; code=$?
t() { [ $code != 0 ] && [ -z "$(ls -A $W/blobs)" ] && grep -q "SHA-256 differs" $W/out; }
check "the off-site copy refuses a newest backup that was changed" t

# --- the restore
restore() { run restore.sh $db $files --yes; code=$?; }
refused() { [ $code = 2 ] && untouched; }
went_on() { [ $code = 0 ] && grep -q "CREATE DATABASE" $W/sql; }
fresh; make_backup; restore
check "a good backup restores" went_on
fresh; make_backup; echo changed >> $db; restore
check "a changed dump is refused before anything changes" refused
fresh; make_backup; sha $db > $W/db.dbsha; echo changed >> $db; printf '%s  %s\n' "$(sha $db)" "${db##*/}" "$(sha $files)" "${files##*/}" > $sums; restore
check "also when the list beside it was changed to match" refused
fresh; make_backup; echo changed >> $db; export SKIP_CHECKSUM=1; restore
check "SKIP_CHECKSUM=1 restores it all the same" went_on
fresh; make_backup; rm $sums; restore
t() { went_on && { [ ! -f $S/backup-lib.sh ] || grep -q "no checksum is recorded" $W/out; }; }
check "a backup from before checksums restores, with a note" t
bad_archive() { rm -rf $W/evil; mkdir -p $W/evil/storage/2026; echo x > $W/evil/storage/2026/real; (cd $W/evil && "$@"); rm -f $sums; }
fresh; make_backup; bad_archive bash -c "ln -s /proc/self/environ storage/2026/aa && tar czf $files storage"; tar tvzf $files | grep -q '^l' || exit 3; restore
check "an archive with a link is refused before anything changes" refused
fresh; make_backup; bad_archive bash -c "ln storage/2026/real storage/2026/same && tar czf $files storage"; tar tvzf $files | grep -q '^h' || exit 3; restore
check "one with a hard link too" refused
fresh; make_backup; bad_archive bash -c "echo x > out && tar czPf $files --transform 's,^out,storage/../../out,' storage out"; restore
check "one with a file outside the storage folder too" refused
fresh; make_backup; bad_archive bash -c "echo x > 'other file' && tar czf $files storage 'other file'"; restore
check "and one with anything beside it" refused
