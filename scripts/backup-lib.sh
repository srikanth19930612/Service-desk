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
  [ -f "$1" ] && [ ! -L "$1" ] && [[ "${1##*/}" =~ ^(db-[A-Za-z0-9._-]{1,80}\.dump|storage-[A-Za-z0-9._-]{1,80}\.tar\.gz|sha256-[A-Za-z0-9._-]{1,80}\.txt)$ ]]
}

# newest_backup <folder>: the newest database dump in it, or nothing.
newest_backup() {
  local f
  while IFS= read -r f; do
    if backup_file "$f"; then printf '%s\n' "$f"; return 0; fi
  done < <(ls -1t "$1"/db-*.dump 2> /dev/null || true)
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
  case "$name" in
    db-*.dump) stamp="${name#db-}"; stamp="${stamp%.dump}"; column="dbSha256" ;;
    storage-*.tar.gz) stamp="${name#storage-}"; stamp="${stamp%.tar.gz}"; column="filesSha256" ;;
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
