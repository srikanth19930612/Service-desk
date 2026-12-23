# Sourced by the backup, off-site, restore and drill scripts (SEC-35). They run on the server with
# more rights than the app, so what they take from the database, from a backup folder others may
# write to, or from a backup's files is checked here, in one place. Needs scripts/db-user.sh first.

# owner_setting <name>: a setting of the server's owner, from the environment or .env.deploy.
owner_setting() {
  local value="${!1-}"
  if [ -z "$value" ] && [ -f .env.deploy ]; then
    value="$(sed -n "s/^$1=//p" .env.deploy | tail -n 1 | tr -d "\"' \r")"
  fi
  printf '%s' "$value"
}

# min_keep_days: the fewest days a backup asked for in the database is kept (SEC-37). Setup rights, or
# the app's access to the database, must not be enough to have older backups deleted.
min_keep_days() {
  local days; days="$(owner_setting BACKUP_MIN_KEEP_DAYS)"
  if [[ "$days" =~ ^[0-9]{1,4}$ ]] && [ "$days" -ge 1 ]; then echo "$((10#$days))"; else echo 7; fi
}

# check_backup_folder <full path> [create]
# Whether a folder named in the database may hold backups: the installation's own ./backups, or one
# inside BACKUP_FOLDERS (environment or .env.deploy), links resolved. Sets FOLDER_REAL; when the
# answer is no, returns 1 with the reason in FOLDER_PROBLEM. "create" makes a missing folder.
check_backup_folder() {
  local folder="$1" own roots list root inside="" realroot
  FOLDER_REAL=""; FOLDER_PROBLEM=""
  own="$(cd ./backups 2> /dev/null && pwd -P || true)"
  if [ -n "$own" ] && [ "$folder" = "$own" ]; then FOLDER_REAL="$own"; return 0; fi
  if ! [[ "$folder" =~ ^/[A-Za-z0-9._/-]*$ ]] || [[ "/$folder/" == *"/./"* || "/$folder/" == *"/../"* ]]; then
    FOLDER_PROBLEM="The folder $folder is not a plain full path."; return 1
  fi
  case "$folder" in
    /tmp|/tmp/*|/var/tmp|/var/tmp/*|/dev|/dev/*|/proc|/proc/*|/sys|/sys/*|/run|/run/*|/etc|/etc/*|/boot|/boot/*|/bin|/bin/*|/sbin|/sbin/*|/usr|/usr/*|/lib|/lib/*|/lib64|/lib64/*)
      FOLDER_PROBLEM="The folder $folder is a temporary or system folder."; return 1 ;;
  esac
  roots="$(owner_setting BACKUP_FOLDERS)"
  IFS=':' read -r -a list <<< "$roots"
  for root in "${list[@]}"; do
    root="${root%/}"
    [[ "$root" =~ ^/[A-Za-z0-9._/-]+$ ]] || continue
    if [ "$folder" = "$root" ] || [[ "$folder" == "$root"/* ]]; then inside="$root"; break; fi
  done
  if [ -z "$inside" ]; then FOLDER_PROBLEM="The folder $folder is not inside one of BACKUP_FOLDERS on the server."; return 1; fi
  if [ "${2:-}" = "create" ]; then
    if ! mkdir -p "$folder" 2> /dev/null; then FOLDER_PROBLEM="The folder $folder cannot be created on the server."; return 1; fi
  elif [ ! -d "$folder" ]; then
    FOLDER_PROBLEM="The folder $folder is not on this server."; return 1
  fi
  # A link inside an allowed folder must not lead out of it.
  FOLDER_REAL="$(cd "$folder" && pwd -P)"; realroot="$(cd "$inside" && pwd -P)"
  if [ "$FOLDER_REAL" != "$realroot" ] && [[ "$FOLDER_REAL" != "$realroot"/* ]]; then
    FOLDER_REAL=""; FOLDER_PROBLEM="The folder $folder leads outside $inside."; return 1
  fi
}

# recorded_backup_folder <compose command>: the folder of the newest recorded backup, or nothing.
recorded_backup_folder() {
  echo 'SELECT "folder" FROM "BackupRun" WHERE "folder" IS NOT NULL ORDER BY "at" DESC LIMIT 1;' \
    | $1 exec -T db psql -U "$DB_USER" -d servicedesk -qAt 2> /dev/null | tr -d '\r' || true
}

# backup_file <path>: a real file with a backup's name. A link is not one: it could lead to any file
# of the server, which the off-site copy would then upload.
backup_file() {
  [ -f "$1" ] && [ ! -L "$1" ] && [[ "${1##*/}" =~ ^(db-[A-Za-z0-9._-]{1,80}\.dump(\.gpg)?|storage-[A-Za-z0-9._-]{1,80}\.tar\.gz(\.gpg)?|sha256-[A-Za-z0-9._-]{1,80}\.txt)$ ]]
}

# newest_backup <folder>: the newest database dump in it, encrypted or not, or nothing.
newest_backup() {
  local f
  while IFS= read -r f; do
    if backup_file "$f"; then printf '%s\n' "$f"; return 0; fi
  done < <(ls -1t "$1"/db-*.dump "$1"/db-*.dump.gpg 2> /dev/null || true)
}

# backup_stamp <db-*.dump[.gpg] or storage-*.tar.gz[.gpg]>: the time in its name.
backup_stamp() {
  local name="${1##*/}"
  name="${name%.gpg}"
  case "$name" in
    db-*.dump) name="${name#db-}"; name="${name%.dump}" ;;
    storage-*.tar.gz) name="${name#storage-}"; name="${name%.tar.gz}" ;;
  esac
  printf '%s' "$name"
}

# storage_of <db-*.dump[.gpg]>: the attachments file made with it: beside it, and encrypted when it is.
storage_of() {
  local stamp gpg=""
  stamp="$(backup_stamp "$1")"
  case "$1" in *.gpg) gpg=".gpg" ;; esac
  printf '%s/storage-%s.tar.gz%s' "$(dirname "$1")" "$stamp" "$gpg"
}

# Phase 413: encrypted backups. The server's owner names a file that holds a passphrase in
# BACKUP_PASSPHRASE_FILE (environment or .env.deploy). backup.sh then encrypts what it makes with
# GnuPG (AES-256, with a check that the file was not changed), as db-<time>.dump.gpg and
# storage-<time>.tar.gz.gpg; the copies off the server are these same files. A restore, the drill
# and anyone with the passphrase and gpg can open them: gpg --decrypt, nothing of this desk needed.
#
# backup_passphrase: sets PASSPHRASE_FILE, empty when backups are not encrypted. Returns 1 with the
# reason in PASSPHRASE_PROBLEM when a file is named but must not be used. $1: the backup folder the
# passphrase must not lie in (a key beside what it locks protects nothing).
backup_passphrase() {
  local file folder="${1:-}" real mode
  PASSPHRASE_FILE=""; PASSPHRASE_PROBLEM=""
  file="$(owner_setting BACKUP_PASSPHRASE_FILE)"
  [ -n "$file" ] || return 0
  if ! [[ "$file" =~ ^/[A-Za-z0-9._/-]+$ ]]; then PASSPHRASE_PROBLEM="BACKUP_PASSPHRASE_FILE must be a plain full path."; return 1; fi
  if [ ! -f "$file" ] || [ -L "$file" ]; then PASSPHRASE_PROBLEM="The passphrase file $file is not there, or is a link."; return 1; fi
  if [ "$(wc -c < "$file" | tr -d ' ')" -lt 24 ]; then PASSPHRASE_PROBLEM="The passphrase in $file is shorter than 24 characters."; return 1; fi
  mode="$(stat -c %a "$file" 2> /dev/null || echo 600)"
  if [ "${BACKUP_PASSPHRASE_ANY_MODE:-}" != "1" ] && [[ "$mode" != *00 ]]; then
    PASSPHRASE_PROBLEM="The passphrase file $file can be read by others on this server (mode $mode). Run: chmod 600 $file"; return 1
  fi
  if [ -n "$folder" ] && [ -d "$folder" ]; then
    real="$(cd "$(dirname "$file")" && pwd -P)"; folder="$(cd "$folder" && pwd -P)"
    if [ "$real" = "$folder" ] || [[ "$real" == "$folder"/* ]]; then
      PASSPHRASE_PROBLEM="The passphrase file $file lies in the backup folder. Keep it somewhere else on the server, and a copy of it off the server."; return 1
    fi
  fi
  if ! command -v gpg > /dev/null 2>&1; then PASSPHRASE_PROBLEM="BACKUP_PASSPHRASE_FILE is set but gpg is not installed (apt-get install gnupg)."; return 1; fi
  PASSPHRASE_FILE="$file"
}

# gpg with the passphrase, in a folder of its own: nothing is read from or left in anyone's keyring.
gpg_sealed() {
  local home status=0
  home="$(mktemp -d)"
  gpg --batch --yes --quiet --no-tty --no-options --homedir "$home" --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" "$@" || status=$?
  gpgconf --homedir "$home" --kill gpg-agent > /dev/null 2>&1 || true
  rm -rf -- "$home"
  return "$status"
}

# seal_backup <file> <encrypted file>: needs PASSPHRASE_FILE. The result is read back before it counts.
seal_backup() {
  gpg_sealed --symmetric --cipher-algo AES256 --compress-algo none --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 --output "$2" "$1" || return 1
  [ "$(gpg_sealed --decrypt "$2" 2> /dev/null | sha256sum | cut -c1-64)" = "$(file_sha256 "$1")" ]
}

# open_backup <backup file>: sets OPENED to a file that can be read as it is: the file itself, or,
# for an encrypted one, a new decrypted copy (OPENED_COPY=1: the caller removes it). Returns 1 with
# the reason in OPEN_PROBLEM. The copy goes to BACKUP_TMP, else TMPDIR, else /tmp.
open_backup() {
  local out
  OPENED="$1"; OPENED_COPY=0; OPEN_PROBLEM=""
  case "$1" in *.gpg) ;; *) return 0 ;; esac
  OPENED=""
  if ! backup_passphrase; then OPEN_PROBLEM="$PASSPHRASE_PROBLEM"; return 1; fi
  if [ -z "$PASSPHRASE_FILE" ]; then
    OPEN_PROBLEM="${1##*/} is encrypted. Name the file that holds its passphrase in BACKUP_PASSPHRASE_FILE."; return 1
  fi
  out="$(mktemp "${BACKUP_TMP:-${TMPDIR:-/tmp}}/.opened-XXXXXX")" || { OPEN_PROBLEM="No room to open ${1##*/}."; return 1; }
  # A changed file is only known at its end, when part of it is already written: never keep that.
  if ! gpg_sealed --decrypt --output "$out" "$1" 2> /dev/null; then
    rm -f -- "$out"
    OPEN_PROBLEM="${1##*/} cannot be opened: the passphrase is not the one it was made with, or the file was changed."; return 1
  fi
  OPENED="$out"; OPENED_COPY=1
}

# archive_problem <storage-*.tar.gz>: says why it must not be unpacked, or nothing. Only files and
# folders under storage/ belong in it: the app would follow a link to whatever it points at and
# serve that as an attachment.
archive_problem() {
  local list line
  list="$(mktemp)"
  if ! LC_ALL=C tar tvzf - --numeric-owner < "$1" > "$list" 2> /dev/null; then
    echo "it is damaged or cannot be listed"
  elif line="$(LC_ALL=C grep -m 1 -v '^[-d]' "$list")"; then
    echo "it holds something other than files and folders: $(printf '%s' "$line" | cut -c1-200)"
  elif line="$(LC_ALL=C sed -E 's/^[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ //' "$list" | awk '!found && (!/^storage(\/|$)/ || /(^|\/)\.\.(\/|$)/) { found = 1; print } END { exit !found }')"; then
    echo "it holds a file outside the storage folder: $(printf '%s' "$line" | cut -c1-200)"
  fi
  rm -f "$list"
}

file_sha256() { sha256sum < "$1" | cut -c1-64; }

# check_checksum <compose command> <db-*.dump or storage-*.tar.gz>
# Compares the file with the SHA-256 recorded when the backup was made: in the live desk's database,
# which someone who can only write to the backup folder cannot change, and in the sha256-<time>.txt
# beside it. Any record that differs: returns 1 with the reason in CHECKSUM_PROBLEM.
# CHECKSUM_FOUND is 0 when there is no record to compare with (a backup from before SEC-35).
check_checksum() {
  local compose="$1" file="$2" name stamp column beside recorded actual r
  CHECKSUM_PROBLEM=""; CHECKSUM_FOUND=0
  name="${file##*/}"
  # An encrypted backup's checksums are those of the encrypted files: it is checked before it is opened.
  case "$name" in
    db-*.dump|db-*.dump.gpg) stamp="$(backup_stamp "$name")"; column="dbSha256" ;;
    storage-*.tar.gz|storage-*.tar.gz.gpg) stamp="$(backup_stamp "$name")"; column="filesSha256" ;;
    *) return 0 ;;
  esac
  [[ "$stamp" =~ ^[A-Za-z0-9._-]{1,80}$ ]] || return 0
  recorded="$(echo "SELECT \"$column\" FROM \"BackupRun\" WHERE \"name\" = :'stamp' AND \"$column\" IS NOT NULL ORDER BY \"at\" DESC LIMIT 1;" \
    | $compose exec -T db psql -U "$DB_USER" -d servicedesk -qAt -v stamp="$stamp" 2> /dev/null | tr -d '\r' || true)"
  beside="$(dirname "$file")/sha256-$stamp.txt"
  # Only the line for this very name is read: checking "whatever the list names" would let a
  # changed list pass while this file goes unchecked.
  if backup_file "$beside"; then beside="$(tr -d '\r' < "$beside" | awk -v n="$name" '$2 == n || $2 == "*" n { print $1; exit }')"; else beside=""; fi
  [ -n "$recorded$beside" ] || return 0
  CHECKSUM_FOUND=1
  actual="$(file_sha256 "$file")"
  for r in "$recorded" "$beside"; do
    if [ -n "$r" ] && [ "$r" != "$actual" ]; then
      CHECKSUM_PROBLEM="$name is not the file that was backed up: its SHA-256 differs from the one recorded"; return 1
    fi
  done
}
