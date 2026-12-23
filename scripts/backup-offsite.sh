#!/usr/bin/env bash
# Off-site copy of the backups (docs/SERVER-SETUP-AZURE.md, step 8). Uploads the backup files in
# ./backups (or BACKUP_DIR) that the Azure storage container does not have yet, signed in as the
# VM's own managed identity, so no storage key is kept on the server. Then it checks that the
# newest backup is in the container whole, and writes the outcome to Setup > System log.
#
#   BACKUP_STORAGE_ACCOUNT=<account> scripts/backup-offsite.sh
#
# Nightly from cron, right after scripts/backup.sh (one line):
#   15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1 && BACKUP_STORAGE_ACCOUNT=<account> scripts/backup-offsite.sh >> backups/backup.log 2>&1
#
# Settings: BACKUP_STORAGE_ACCOUNT (required), BACKUP_CONTAINER (default servicedesk-backups),
# BACKUP_DIR (default ./backups), OFFSITE_RECORD=0 to leave no System log entry.
# Needs the Azure CLI (az) and the role Storage Blob Data Contributor on the container for the
# VM's identity. It never overwrites a file already in the container, so it is safe to run again
# and works under a retention policy. Ends with 0 when the newest backup is off the server.
set -euo pipefail

ACCOUNT="${BACKUP_STORAGE_ACCOUNT:-}"
CONTAINER="${BACKUP_CONTAINER:-servicedesk-backups}"
COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
# The app's own database role, not the superuser (SEC-34).
. "$(dirname "$0")/db-user.sh" "$COMPOSE"
# The checks on folders and files the scripts share (SEC-35).
. "$(dirname "$0")/backup-lib.sh"
# Without BACKUP_DIR: the folder of the newest recorded backup (Setup > Backups may have chosen
# another than ./backups, Phase 366), checked as backup.sh checks it.
folder_problem=""
if [ -z "${BACKUP_DIR:-}" ]; then
  newest_folder="$(recorded_backup_folder "$COMPOSE")"
  if [ -n "$newest_folder" ]; then
    if check_backup_folder "$newest_folder"; then BACKUP_DIR="$FOLDER_REAL"; else folder_problem="$FOLDER_PROBLEM"; fi
  fi
fi
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RECORD="${OFFSITE_RECORD:-1}"

# One line in Setup > System log, written with psql as backup.sh records its runs.
record() {
  [ "$RECORD" = "1" ] || return 0
  local type="$1" message="${2//\'/\'\'}"
  if ! $COMPOSE exec -T db psql -U "$DB_USER" -d servicedesk -v ON_ERROR_STOP=1 -q -c \
    "INSERT INTO \"SystemLog\" (\"id\", \"message\", \"module\", \"subModule\", \"action\", \"type\", \"createdAt\") VALUES (gen_random_uuid()::text, '$message', 'Admin', 'System status', 'Backup', '$type', now() AT TIME ZONE 'UTC')" > /dev/null 2>&1; then
    echo "[offsite] warning: the outcome could not be written to the System log" >&2
  fi
}
fail() {
  echo "[offsite] FAILED: $1" >&2
  record ERROR "Off-site backup copy failed: $1."
  exit 1
}

[ -n "$ACCOUNT" ] || fail "BACKUP_STORAGE_ACCOUNT is not set"
command -v az > /dev/null 2>&1 || fail "the Azure CLI (az) is not installed"

# Never another folder instead: an older backup there would look like today's copy (SEC-35).
[ -z "$folder_problem" ] || fail "the newest backup is recorded in a folder that is not used: ${folder_problem%.}. Set BACKUP_DIR if it is right"
newest="$(newest_backup "$BACKUP_DIR")"
[ -n "$newest" ] || fail "there is no backup in $BACKUP_DIR"
stamp="$(backup_stamp "$newest")"
files="$(storage_of "$newest")"
{ backup_file "$files" && [ -s "$files" ]; } || fail "the attachments file of backup $stamp is missing"
for file in "$newest" "$files"; do check_checksum "$COMPOSE" "$file" || fail "$CHECKSUM_PROBLEM"; done

az login --identity --allow-no-subscriptions --only-show-errors > /dev/null 2>&1 \
  || fail "the VM's managed identity could not sign in to Azure (is it turned on for the VM?)"

# SEC-37: without a retention policy on the container, whoever breaks into this server can delete the
# copies too. The copy is still made, and the System log says what is missing.
immutable="$(az storage container show --account-name "$ACCOUNT" --name "$CONTAINER" --auth-mode login \
  --query "properties.hasImmutabilityPolicy" --output tsv --only-show-errors 2> /dev/null | tr -d '\r' || true)"
if [ "$immutable" = "false" ]; then
  echo "[offsite] warning: the container $CONTAINER has no retention policy: the copies in it can be deleted from this server (docs/SERVER-SETUP-AZURE.md, section 1)" >&2
  record ERROR "Off-site backup copy: the container $ACCOUNT/$CONTAINER has no retention policy, so the copies in it can be deleted from this server (docs/SERVER-SETUP-AZURE.md, section 1)."
fi

# What the container already has: one "name<TAB>bytes" line per file.
listing() {
  az storage blob list --account-name "$ACCOUNT" --container-name "$CONTAINER" --auth-mode login \
    --num-results "*" --query "[].[name, properties.contentLength]" --output tsv --only-show-errors
}
held="$(listing)" || fail "the container $CONTAINER in $ACCOUNT cannot be read (check the identity's role on it)"

uploaded=0
for file in "$BACKUP_DIR"/db-*.dump "$BACKUP_DIR"/db-*.dump.gpg "$BACKUP_DIR"/storage-*.tar.gz "$BACKUP_DIR"/storage-*.tar.gz.gpg "$BACKUP_DIR"/sha256-*.txt; do
  # Only backups, and never through a link: it could lead to any file of this server (SEC-35).
  backup_file "$file" || continue
  name="$(basename "$file")"
  if printf '%s\n' "$held" | cut -f1 | grep -qxF "$name"; then continue; fi
  if ! check_checksum "$COMPOSE" "$file"; then
    echo "[offsite] left out: $CHECKSUM_PROBLEM" >&2
    continue
  fi
  echo "[offsite] uploading $name"
  az storage blob upload --account-name "$ACCOUNT" --container-name "$CONTAINER" --auth-mode login \
    --name "$name" --file "$file" --validate-content --no-progress --only-show-errors > /dev/null \
    || fail "uploading $name"
  uploaded=$((uploaded + 1))
done

# The newest backup must be there whole: the same size as here.
held="$(listing)" || fail "the container $CONTAINER in $ACCOUNT cannot be read after the upload"
for file in "$newest" "$files" "$BACKUP_DIR/sha256-$stamp.txt"; do
  [ -f "$file" ] || continue
  name="$(basename "$file")"
  here="$(wc -c < "$file" | tr -d ' ')"
  there="$(printf '%s\n' "$held" | awk -F'\t' -v n="$name" '$1 == n { print $2 }' | tr -d '\r')"
  [ -n "$there" ] || fail "$name is not in the container"
  [ "$there" = "$here" ] || fail "$name is $there bytes in the container but $here bytes here"
done

echo "[offsite] backup $stamp is in $ACCOUNT/$CONTAINER ($uploaded files uploaded)"
record INFO "Off-site backup copy: backup $stamp is in $ACCOUNT/$CONTAINER ($uploaded files uploaded)."
