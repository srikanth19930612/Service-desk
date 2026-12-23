#!/usr/bin/env bash
# Phase 413: encrypted backups, tried in a throwaway Linux container with stand-ins for docker
# compose, the Azure CLI and gpg (the image has none: the stand-in keeps what gpg promises: the
# right passphrase opens the file, another does not, and a changed file is refused at its end with
# part of it already written). Real gpg is tried by scripts/test/recover.sh and by the restore drill.
# Run by src/lib/phase413.int.test.ts; never on a server: it writes under /srv.
#   docker run --rm --network none -v <scripts>:/in:ro node:24-bookworm-slim bash /in/test/phase413.sh /in
# Prints "ok <case>" or "not ok <case>" for each.
set -u
[ -f /.dockerenv ] || { echo "only inside a container" >&2; exit 2; }
IN="${1:-/in}"
W=/srv/w; S=$W/scripts; D=$W/desk; B=$D/backups; K=$W/keys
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
      *'SELECT "folder"'*) cat $W/db.folder 2> /dev/null ;;
      *'SELECT "dbSha256"'*) cat $W/db.dbsha 2> /dev/null ;;
      *'SELECT "filesSha256"'*) cat $W/db.filessha 2> /dev/null ;;
    esac; exit 0 ;;
  "exec -T db pg_dump "*) echo "the database" ;;
  # What a restore is given, kept: it must be the backup itself, not its encrypted form.
  "exec -T db pg_restore --list") cat > $W/listed ;;
  "exec -T db pg_restore "*) cat > $W/restored ;;
  "exec -T web tar "*) shift 3; exec "$@" ;;
  *" web -c "*) cat > $W/unpacked ;;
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
# gpg: "SEALED <passphrase's hash> <content's hash>" and the content after it.
cat > $W/bin/gpg <<'STUB'
#!/usr/bin/env bash
pass=""; out=""; mode=""; in=""; prev=""
for a in "$@"; do
  case "$prev" in --passphrase-file) pass="$a" ;; --output) out="$a" ;; esac
  case "$a" in --symmetric) mode=seal ;; --decrypt) mode=open ;; esac
  prev="$a"
done
in="$prev"
[ -n "$pass" ] && [ -f "$pass" ] && [ -f "$in" ] || exit 2
key="$(sha256sum < "$pass" | cut -c1-16)"
emit() { if [ -n "$out" ]; then cat > "$out"; else cat; fi; }
if [ "$mode" = seal ]; then
  { printf 'SEALED %s %s\n' "$key" "$(sha256sum < "$in" | cut -c1-64)"; cat "$in"; } | emit
elif [ "$mode" = open ]; then
  read -r word k sum < "$in" || exit 2
  [ "$word" = SEALED ] && [ "$k" = "$key" ] || { echo "gpg: decryption failed: Bad session key" >&2; exit 2; }
  tail -n +2 "$in" | emit
  [ "$(tail -n +2 "$in" | sha256sum | cut -c1-64)" = "$sum" ] || { echo "gpg: WARNING: encrypted message has been manipulated!" >&2; exit 2; }
else
  exit 2
fi
STUB
printf '#!/bin/sh\nexit 0\n' > $W/bin/gpgconf
chmod +x $W/bin/*
export PATH="$W/bin:$PATH" COMPOSE=compose PROD_COMPOSE=compose BACKUP_STORAGE_ACCOUNT=acc BACKUP_TMP=$W/tmp

fresh() {
  rm -rf $D $K $W/blobs $W/db.* $W/calls $W/sql $W/tmp $W/listed $W/restored $W/unpacked /data/storage
  mkdir -p $B $K $W/blobs $W/tmp /data/storage/2026/01; echo "an attachment" > /data/storage/2026/01/aa; : > $W/sql; : > $W/calls
  echo "a passphrase of more than enough characters" > $K/pass; chmod 600 $K/pass
  cd $D || exit 1; unset BACKUP_DIR BACKUP_FOLDERS SKIP_CHECKSUM; export BACKUP_PASSPHRASE_FILE=$K/pass
}
T1=20260101T000000Z
make_backup() { BACKUP_DIR="${1:-$B}" BACKUP_STAMP="${2:-$T1}" bash $S/backup.sh > $W/out 2>&1; }
run() { bash "$S/$@" > $W/out 2>&1; }
untouched() { ! grep -q "CREATE DATABASE" $W/sql && ! grep -q "^stop\|^up" $W/calls; }
check() { local name="$1"; shift; if "$@"; then echo "ok $name"; else echo "not ok $name"; sed 's/^/#   /' $W/out | tail -n 5; fi; }
sha() { sha256sum < "$1" | cut -c1-64; }
db=$B/db-$T1.dump.gpg; files=$B/storage-$T1.tar.gz.gpg; sums=$B/sha256-$T1.txt
nothing_made() { [ -z "$(ls -A $B)" ]; }

# --- making a backup
fresh; make_backup; code=$?
t() { [ $code = 0 ] && [ -s $db ] && [ -s $files ] && [ "$(ls -A $B | wc -l)" = 3 ] && (cd $B && sha256sum -c --quiet sha256-$T1.txt) \
  && grep -q "db_sha=$(sha $db)" $W/calls && grep -q "encrypted=true" $W/calls; }
check "with a passphrase both files are encrypted, named .gpg, and nothing else is left" t
t() { head -n 1 $db | grep -q '^SEALED ' && ! tail -n +2 $db | cmp -s - /dev/null && gzip -t < $files 2> /dev/null; [ $? != 0 ] && head -n 1 $files | grep -q '^SEALED '; }
check "what lies in the folder is not the plain backup" t
t() { grep -q "the database" $W/listed; }
check "the dump is read back before it is encrypted" t

fresh; unset BACKUP_PASSPHRASE_FILE; make_backup; code=$?
t() { [ $code = 0 ] && [ -s $B/db-$T1.dump ] && [ ! -e $db ] && grep -q "encrypted=false" $W/calls; }
check "without one the backup is made as before" t

fresh; export BACKUP_PASSPHRASE_FILE=$K/none; make_backup; code=$?
t() { [ $code != 0 ] && nothing_made && grep -q "is not there" $W/out; }
check "a passphrase file that is named but missing stops the backup: none is left plain" t
fresh; cp $K/pass $B/pass; chmod 600 $B/pass; export BACKUP_PASSPHRASE_FILE=$B/pass; make_backup; code=$?
t() { [ $code != 0 ] && [ ! -e $db ] && [ ! -e $B/db-$T1.dump ] && grep -q "lies in the backup folder" $W/out; }
check "a passphrase kept in the backup folder is refused" t
fresh; chmod 644 $K/pass; make_backup; code=$?
t() { [ $code != 0 ] && nothing_made && grep -q "can be read by others" $W/out; }
check "and one others on the server can read" t
fresh; echo short > $K/pass; make_backup; code=$?
t() { [ $code != 0 ] && nothing_made && grep -q "shorter than 24" $W/out; }
check "and a short one" t
fresh; ln -s $K/pass $K/link; export BACKUP_PASSPHRASE_FILE=$K/link; make_backup; code=$?
t() { [ $code != 0 ] && nothing_made; }
check "and a link" t

# --- old backups go, of both kinds
fresh
for d in 01 03 20 40; do for n in "db-$(date -u -d "$((10#$d)) days ago" +%Y%m%d)T000000Z.dump.gpg" "storage-$(date -u -d "$((10#$d)) days ago" +%Y%m%d)T000000Z.tar.gz.gpg"; do echo $d > $B/$n; touch -d "$((10#$d)) days ago" $B/$n; done; done
KEEP_DAYS=14 BACKUP_DIR=$B BACKUP_STAMP=$T1 bash $S/backup.sh > $W/out 2>&1; code=$?
t() { [ $code = 0 ] && [ "$(ls $B/db-*.dump.gpg | wc -l)" = 3 ] && [ "$(ls $B/storage-*.tar.gz.gpg | wc -l)" = 3 ] && ! ls $B | grep -q "$(date -u -d '40 days ago' +%Y%m%d)"; }
check "encrypted backups past their days are deleted, the others stay" t

# --- the copies off the server are the encrypted files
fresh; make_backup; echo $B > $W/db.folder; run backup-offsite.sh; code=$?
t() { [ $code = 0 ] && [ "$(ls $W/blobs | wc -l)" = 3 ] && cmp -s $db $W/blobs/db-$T1.dump.gpg && cmp -s $files $W/blobs/storage-$T1.tar.gz.gpg && ! grep -rq "the database" $W/blobs/storage-$T1.tar.gz.gpg; }
check "the off-site copy uploads the encrypted files" t
fresh; make_backup; echo changed >> $db; run backup-offsite.sh; code=$?
t() { [ $code != 0 ] && [ -z "$(ls -A $W/blobs)" ] && grep -q "SHA-256 differs" $W/out; }
check "and refuses a changed one" t

# --- the restore
restore() { run restore.sh $db $files --yes; code=$?; }
refused() { [ $code = 2 ] && untouched; }
went_on() { [ $code = 0 ] && grep -q "CREATE DATABASE" $W/sql; }
tidy() { [ -z "$(ls -A $W/tmp)" ]; }
fresh; make_backup; restore
t() { went_on && [ "$(cat $W/restored)" = "the database" ] && tar tzf - < $W/unpacked | grep -q 'storage/2026/01/aa'; }
check "an encrypted backup restores: the database and the attachments are given as they were" t
check "the opened copies are removed afterwards" tidy
fresh; make_backup; echo "another passphrase, which is not the right one" > $K/pass; restore
t() { refused && grep -q "cannot be opened" $W/out && tidy; }
check "the wrong passphrase restores nothing" t
fresh; make_backup; unset BACKUP_PASSPHRASE_FILE; restore
t() { refused && grep -q "is encrypted. Name the file" $W/out; }
check "and so does none" t
fresh; make_backup; echo changed >> $db; restore
t() { refused && grep -q "SHA-256 differs" $W/out; }
check "a changed encrypted file is refused by its checksum, before it is opened" t
fresh; make_backup; echo changed >> $files; export SKIP_CHECKSUM=1; restore
t() { refused && grep -q "cannot be opened" $W/out && tidy; }
check "and by gpg when the checksum is skipped: what was half opened is not kept" t
fresh; unset BACKUP_PASSPHRASE_FILE; make_backup; export BACKUP_PASSPHRASE_FILE=$K/pass; run restore.sh $B/db-$T1.dump $B/storage-$T1.tar.gz --yes; code=$?
check "a backup from before the passphrase still restores" went_on
