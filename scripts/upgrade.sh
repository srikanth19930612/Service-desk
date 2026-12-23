#!/usr/bin/env bash
# Upgrades the production stack to a new version, and goes back by itself when the desk does not
# answer afterwards (Phase 395). Run it in the installation's folder, as the user who owns it:
#
#   scripts/upgrade.sh /tmp/servicedesk-<date>.bundle   a release bundle (scripts/release-bundle.sh)
#   scripts/upgrade.sh                                  from the repository this folder was cloned from
#   scripts/upgrade.sh --check                          only the checks below; changes nothing
#   scripts/upgrade.sh --back                           back to the version before the last upgrade
#
# An upgrade, in this order; a step that fails ends it, and what was done so far is undone:
#   1. reads the new version (nothing changes yet) and checks that the desk is well now;
#   2. backs up (scripts/backup.sh); without a backup it does not go on;
#   3. keeps what going back needs in backups/upgrade: the version, .env.deploy and the image;
#   4. moves the code to the new version and builds its image, with the desk still up;
#   5. tries the new image on a copy of that backup (scripts/restore-drill.sh): its migrations
#      run there first, not on the live data;
#   6. starts the new version (the desk is away for some seconds);
#   7. checks: every service runs and none keeps restarting, web reports the new version, and the
#      sign-in page and the health check answer through the public address, as people reach them.
# When a check in 7 fails it starts the version from before again and checks that one the same way.
# Going back never changes the database: migrations the new version applied stay, and the old
# version then runs on them. That brings the desk back, but the old version was not made for them:
# the script says how many there are. Upgrade again once the fault is fixed; if the old version
# misbehaves meanwhile, restore the backup from step 2 (scripts/restore.sh). The script names that
# backup and leaves the restore to a person, as it loses what was entered since.
#
# It ends with 0 when the desk runs the new version, 1 when it runs the old one (nothing to do
# but read why), 2 when the desk needs a person now. Everything is also written to
# backups/upgrade/upgrade-<time>.log, and a dropped SSH session does not stop it.
#
# Settings: UPGRADE_WAIT (seconds the checks may take, default 300), UPGRADE_DRILL=0 (skip step 5),
# UPGRADE_MIN_FREE_GB (free disk needed, default 5), and --force as the first word: go on although
# the desk does not pass its checks now, or build and start the version already here.
set -euo pipefail
# Git Bash on Windows would rewrite /login and the like into Windows paths.
export MSYS_NO_PATHCONV=1

COMPOSE="${COMPOSE:-docker compose --env-file .env.deploy -f docker-compose.prod.yml}"
KEEP=backups/upgrade
IMAGE=servicedesk:latest
KEPT_IMAGE=servicedesk:before-upgrade
WAIT="${UPGRADE_WAIT:-300}"
SETTLE="${UPGRADE_SETTLE:-15}"
LOG=/dev/null
BODY=""
PROBLEM=""
VIA=""
CODE=""
FORCE=0

say() {
  printf '[upgrade] %s\n' "$*" >> "$LOG"
  # The screen may be gone (a dropped session); the log is not.
  printf '[upgrade] %s\n' "$*" 2> /dev/null || true
}
die() { say "$*"; exit 1; }
short() { git rev-parse --short "$1" 2> /dev/null || printf '%s' "$1"; }

# setting <name>: from the environment or .env.deploy.
setting() {
  local value="${!1-}"
  if [ -z "$value" ] && [ -f .env.deploy ]; then
    value="$(sed -n "s/^$1=//p" .env.deploy | tail -n 1 | tr -d "\"' \r")"
  fi
  printf '%s' "$value"
}

# fetch <path>: asks the desk for a page at its public address (APP_URL), the certificate checked.
# Sets CODE (the HTTP status, 000 for no answer), BODY (the page) and VIA.
# Some servers cannot reach their own public address. Only then it asks the proxy on this server
# under the public name instead: a proxy that is down gives no answer either way.
fetch() {
  local url host port rc=0 own out insecure=()
  url="$(setting APP_URL)"; url="${url%/}"
  host="${url#*://}"; host="${host%%/*}"
  case "$url" in http://*) port=80 ;; *) port=443 ;; esac
  case "$host" in *:*) port="${host##*:}"; host="${host%%:*}" ;; esac
  own=(--resolve "$host:$port:127.0.0.1")
  # Caddy sends http:// on to https://: the same name, port 443.
  [ "$port" = 443 ] || own+=(--resolve "$host:443:127.0.0.1")
  # Caddy's own certificate for a name on this computer is not one curl knows.
  case "$host" in localhost | *.localhost) insecure=(-k) ;; esac
  VIA="its public address"
  out="$(curl -sS -L --max-redirs 3 ${insecure[@]+"${insecure[@]}"} -w '\n%{http_code}' --max-time 20 "$url$1" 2>> "$LOG")" || rc=$?
  case "$rc" in
    6 | 7 | 28)
      rc=0; VIA="the proxy on this server (the server cannot reach its own public address)"
      out="$(curl -sS -L --max-redirs 3 ${insecure[@]+"${insecure[@]}"} -w '\n%{http_code}' --max-time 20 "${own[@]}" "$url$1" 2>> "$LOG")" || rc=$?
      ;;
  esac
  # The status is the last line; the page is what comes before it.
  CODE="${out##*$'\n'}"; BODY="${out%$'\n'*}"
  [ "$rc" -eq 0 ] || CODE=000
}

# check_once <version>: one look at the desk. <version> is what web must report, or "" for any.
# Returns 1 with the reason in PROBLEM.
check_once() {
  local want="$1" rows row svc state health code got needed="db web worker"
  PROBLEM=""
  rows="$($COMPOSE ps -a --format '{{.Service}}|{{.State}}|{{.Health}}|{{.ExitCode}}' 2>> "$LOG" | tr -d '\r')" || { PROBLEM="docker compose does not answer"; return 1; }
  # An installation behind its own proxy has no caddy service (docs/DEPLOYMENT.md, section 6).
  case "$HAS_CADDY" in 1) needed="$needed caddy" ;; esac
  for svc in $needed; do
    row="$(printf '%s\n' "$rows" | awk -F'|' -v s="$svc" '$1 == s { print; exit }')"
    IFS='|' read -r _ state health code <<< "$row"
    [ "$state" = running ] || { PROBLEM="$svc is ${state:-not there}"; return 1; }
    case "$svc" in
      db | web) [ "$health" = healthy ] || { PROBLEM="$svc is not healthy (${health:-no answer})"; return 1; } ;;
    esac
  done
  # The steps that run once and end: both must have ended well.
  for svc in db-role migrate; do
    row="$(printf '%s\n' "$rows" | awk -F'|' -v s="$svc" '$1 == s { print; exit }')"
    [ -n "$row" ] || continue
    IFS='|' read -r _ state health code <<< "$row"
    [ "$state" = exited ] && [ "$code" = 0 ] || { PROBLEM="the $svc step did not end well ($state, exit ${code:-?}); see: logs $svc"; return 1; }
  done
  if [ -n "$want" ]; then
    got="$($COMPOSE exec -T web sh -c 'printf %s "$APP_VERSION"' 2>> "$LOG" | tr -d '\r' || true)"
    [ "$got" = "$want" ] || { PROBLEM="web runs version ${got:-unknown}, not $want"; return 1; }
  fi
  fetch /login
  [ "$CODE" = 200 ] || { PROBLEM="the sign-in page answers $CODE through $VIA"; return 1; }
  fetch "/api/health?worker=required"
  if [ "$CODE" != 200 ] || [[ "$BODY" != *'"status":"ok"'* ]]; then
    PROBLEM="the health check answers $CODE through $VIA: $(printf '%s' "${BODY:0:200}" | tr -d '\r\n')"; return 1
  fi
}

# How often each container was started again by Docker; a service in a loop counts up.
restarts() {
  local ids
  ids="$($COMPOSE ps -aq 2>> "$LOG" | tr -d '\r' | tr '\n' ' ')"
  [ -n "${ids// /}" ] || { echo none; return 0; }
  # shellcheck disable=SC2086
  docker inspect -f '{{.Name}}={{.RestartCount}}' $ids 2>> "$LOG" | tr -d '\r' | sort | tr '\n' ' ' || true
}

# desk_answers <version> <seconds>: waits until the desk passes check_once twice, $SETTLE seconds
# apart, with no container restarted in between. Returns 1 when the time is up; PROBLEM says why.
desk_answers() {
  local want="$1" deadline first second
  deadline=$(( $(date +%s) + $2 ))
  while :; do
    if check_once "$want"; then
      first="$(restarts)"
      sleep "$SETTLE"
      if check_once "$want"; then
        second="$(restarts)"
        [ "$first" != "$second" ] || return 0
        PROBLEM="a service keeps restarting ($second)"
      fi
    fi
    [ "$(date +%s)" -lt "$deadline" ] || return 1
    sleep 5
  done
}

# What the services say, for whoever reads the log afterwards.
note_state() {
  { echo "--- services"; $COMPOSE ps -a; echo "--- last log lines"; $COMPOSE logs --tail 30; } >> "$LOG" 2>&1 || true
}

# reread_proxy <version> <version>: Caddy reads deploy/Caddyfile only when it starts, and "up" does
# not start it again for a change in that file alone.
reread_proxy() {
  [ "$HAS_CADDY" = 1 ] || return 0
  if git diff --quiet "$1" "$2" -- deploy/Caddyfile 2>> "$LOG"; then return 0; fi
  say "the proxy's settings differ between the two versions: starting the proxy again to read them"
  $COMPOSE restart caddy >> "$LOG" 2>&1
}

# go_back <code|image|started>: undoes an upgrade as far as it got. The database is not touched.
go_back() {
  local to from branch
  to="$(cat "$KEEP/version")" || return 1
  from="$(git rev-parse HEAD)" || return 1
  branch="$(git branch --show-current)"
  if [ -n "$branch" ]; then
    git checkout -q -B "$branch" "$to" >> "$LOG" 2>&1 || return 1
  else
    git checkout -q --detach "$to" >> "$LOG" 2>&1 || return 1
  fi
  if [ "$1" = code ]; then return 0; fi
  docker tag "$KEPT_IMAGE" "$IMAGE" >> "$LOG" 2>&1 || return 1
  if [ "$1" = image ]; then return 0; fi
  if ! cmp -s "$KEEP/env" .env.deploy; then
    cp -p "$KEEP/env" .env.deploy || return 1
    say "put .env.deploy back as it was before the upgrade"
  fi
  $COMPOSE up -d --remove-orphans >> "$LOG" 2>&1 || return 1
  reread_proxy "$from" "$to" || return 1
}

# What the old version now runs on.
database_note() {
  local n backup
  n="$(cat "$KEEP/migrations" 2> /dev/null || echo 0)"
  backup="$(cat "$KEEP/backup" 2> /dev/null || true)"
  if [ "$n" = 0 ]; then
    say "The new version brought no migrations: the database is as the old version knows it."
    return 0
  fi
  say "The new version's $n migrations stay in the database, and the old version now runs on them."
  say "It answers, but it was not made for them: upgrade again once the fault is fixed. If it"
  say "misbehaves meanwhile, restore the backup made before the upgrade${backup:+ ($backup)} with"
  say "scripts/restore.sh (docs/DEPLOYMENT.md, section 5); that loses what was entered since."
}

restore_hint() {
  local backup
  backup="$(cat "$KEEP/backup" 2> /dev/null || true)"
  say "The database keeps the changes the new version made to it. If the old version cannot work"
  say "with them, restore the backup made before the upgrade${backup:+ ($backup)}: scripts/restore.sh,"
  say "docs/DEPLOYMENT.md section 5. That loses what was entered since. Read $LOG first."
}

# failed <code|image|started> <what failed>: says so, goes back and ends the script.
failed() {
  local went=1
  say "FAILED: $2"
  note_state
  say "going back to $(short "$(cat "$KEEP/version")")"
  go_back "$1" || went=0
  if [ "$1" != started ]; then
    [ "$went" = 1 ] || { say "GOING BACK DID NOT FINISH. The desk was not restarted and still runs the version from before, but the code or the image here is not that version's. See $LOG."; exit 2; }
    say "NOT UPGRADED. The desk was not restarted: it runs the version from before, and the code here is that version's again. See $LOG."
    exit 1
  fi
  if desk_answers "" "$WAIT"; then
    [ "$went" = 1 ] || { say "The desk answers, but going back did not finish. See $LOG."; exit 2; }
    say "WENT BACK. The desk answers again on the version from before, through $VIA."
    database_note
    say "See $LOG for why the upgrade failed."
    exit 1
  fi
  note_state
  say "THE DESK DOES NOT ANSWER after going back: $PROBLEM"
  restore_hint
  exit 2
}

start_log() {
  ( umask 077; mkdir -p "$KEEP" )
  LOG="$KEEP/upgrade-$(date -u +%Y%m%dT%H%M%SZ).log"
  ( umask 077; : >> "$LOG" )
  # The ten newest logs stay.
  # shellcheck disable=SC2012
  ls -1t "$KEEP"/upgrade-*.log 2> /dev/null | tail -n +11 | while read -r f; do rm -f -- "$f"; done || true
}

ready() {
  [ -f docker-compose.prod.yml ] && [ -f .env.deploy ] || { echo "[upgrade] run this in the installation's folder (docker-compose.prod.yml and .env.deploy are not here)" >&2; exit 1; }
  for tool in git docker curl; do
    command -v "$tool" > /dev/null 2>&1 || { echo "[upgrade] $tool is not installed" >&2; exit 1; }
  done
  HAS_CADDY=0
  case " $($COMPOSE config --services 2> /dev/null | tr -d '\r' | tr '\n' ' ' || true)" in *" caddy "*) HAS_CADDY=1 ;; esac
}

unchanged_files() {
  [ -z "$(git status --porcelain --untracked-files=no)" ] || { say "files of the installation were changed here; put them back or commit them first:"; git status --short --untracked-files=no | tee -a "$LOG"; exit 1; }
}

check_only() {
  ready
  if desk_answers "" "${UPGRADE_WAIT:-0}"; then
    say "ok: every service runs, and the sign-in page and the health check answer through $VIA"
    exit 0
  fi
  say "NOT WELL: $PROBLEM"
  exit 1
}

back() {
  ready
  [ -f "$KEEP/version" ] && [ -f "$KEEP/env" ] || { echo "[upgrade] nothing is kept to go back to (no upgrade was made with this script)" >&2; exit 1; }
  docker image inspect "$KEPT_IMAGE" > /dev/null 2>&1 || { echo "[upgrade] the image of the version before ($KEPT_IMAGE) is gone; build that version again instead" >&2; exit 1; }
  start_log
  trap '' HUP
  unchanged_files
  say "going back from $(short HEAD) to $(short "$(cat "$KEEP/version")"); the database stays as it is"
  if ! go_back started; then note_state; say "GOING BACK DID NOT FINISH. See $LOG."; exit 2; fi
  if desk_answers "" "$WAIT"; then
    say "WENT BACK. The desk answers on $(short HEAD), through $VIA."
    database_note
    exit 0
  fi
  note_state
  say "THE DESK DOES NOT ANSWER after going back: $PROBLEM"
  restore_hint
  exit 2
}

upgrade() {
  local bundle="${1:-}" branch="${2:-release}" head new before running resolved free need V id backup migrations

  ready
  start_log
  trap '' HUP
  # One upgrade at a time.
  if command -v flock > /dev/null 2>&1; then
    exec 8< .
    flock -n 8 || die "another upgrade is running here"
  fi
  unchanged_files

  # 1. Read the new version; the files here do not change yet.
  if [ -n "$bundle" ]; then
    [ -f "$bundle" ] || die "there is no bundle at $bundle"
    git bundle verify -q "$bundle" >> "$LOG" 2>&1 || die "the bundle does not verify: copy it again"
    git fetch -q "$bundle" "$branch" >> "$LOG" 2>&1 || die "the bundle has no branch named $branch"
    new="$(git rev-parse FETCH_HEAD)"
  else
    git fetch -q >> "$LOG" 2>&1 || die "git fetch failed; see $LOG"
    new="$(git rev-parse -q --verify '@{u}' 2>> "$LOG")" || die "this folder follows no branch of a repository: name a bundle instead"
  fi
  head="$(git rev-parse HEAD)"
  git merge-base --is-ancestor "$head" "$new" || die "the new version ($(short "$new")) does not continue the one here ($(short "$head")); nothing was changed"

  # The version to go back to is the one the desk runs, also when the code here is already ahead.
  before="$head"
  running="$($COMPOSE exec -T web sh -c 'printf %s "$APP_VERSION"' 2>> "$LOG" | tr -d '\r' || true)"
  if [[ "$running" =~ ^[0-9a-f]{7,40}$ ]] && resolved="$(git rev-parse -q --verify "$running^{commit}" 2> /dev/null)"; then before="$resolved"; fi
  if [ "$new" = "$before" ] && [ "$FORCE" != 1 ]; then
    say "nothing new: the desk already runs $(short "$new")"
    exit 0
  fi

  if ! desk_answers "" "$(( WAIT < 60 ? WAIT : 60 ))"; then
    [ "$FORCE" = 1 ] || die "the desk does not pass its checks now ($PROBLEM), so a failed upgrade could not be told from this. Fix that first, or go on anyway with --force. Nothing was changed."
    say "the desk does not pass its checks now ($PROBLEM); going on because of --force"
  fi
  need="${UPGRADE_MIN_FREE_GB:-5}"
  free="$(df -Pk . | awk 'NR == 2 { print int($4 / 1048576) }')"
  [ "$free" -ge "$need" ] || die "only $free GB free here; the build needs about $need (docker image prune frees old images). Nothing was changed."
  migrations="$(git diff --name-only --diff-filter=A "$before" "$new" -- prisma/migrations 2>> "$LOG" | grep -c '/migration\.sql$' || true)"
  say "from $(short "$before") to $(short "$new"), which brings ${migrations:-0} migrations; $free GB free; log: $LOG"

  # 2. No upgrade without a backup.
  say "backing up"
  scripts/backup.sh >> "$LOG" 2>&1 || die "THE BACKUP FAILED; nothing was changed. See $LOG."
  # shellcheck disable=SC2012
  backup="$(ls -1t "${BACKUP_DIR:-backups}"/db-*.dump "${BACKUP_DIR:-backups}"/db-*.dump.gpg 2> /dev/null | head -n 1 || true)"

  # 3. What going back needs.
  ( umask 077; printf '%s\n' "$before" > "$KEEP/version"; printf '%s\n' "$backup" > "$KEEP/backup"; printf '%s\n' "${migrations:-0}" > "$KEEP/migrations"; cp -p .env.deploy "$KEEP/env" )
  id="$($COMPOSE ps -q web 2>> "$LOG" | tr -d '\r' | head -n 1 || true)"
  if [ -n "$id" ]; then id="$(docker inspect -f '{{.Image}}' "$id" 2>> "$LOG" | tr -d '\r' || true)"; fi
  docker tag "${id:-$IMAGE}" "$KEPT_IMAGE" >> "$LOG" 2>&1 || die "the image the desk runs could not be kept; nothing was changed. See $LOG."

  # 4. The new code, and its image. The desk still runs the old one.
  if [ "$head" != "$new" ]; then
    git merge -q --ff-only "$new" >> "$LOG" 2>&1 || die "the code could not be moved to the new version; nothing was changed. See $LOG."
  fi
  # Caddy has no extra rights and reads its file as anybody would.
  if [ -f deploy/Caddyfile ] && [ $(( 0$(stat -c %a deploy/Caddyfile 2> /dev/null || echo 644) & 4 )) -eq 0 ]; then
    chmod o+r deploy/Caddyfile
    say "deploy/Caddyfile could be read by its owner only; the proxy could not have started. Now anybody can read it."
  fi
  V="$(git describe --always --dirty)"
  say "building $V; the desk stays up, this takes minutes"
  APP_VERSION="$V" $COMPOSE build >> "$LOG" 2>&1 || failed image "the build failed (when it stops at npm ci, scripts/check-lockfile.sh says how to repair the lock file)"

  # 5. Its migrations and its start, on a copy of the backup first.
  if [ "${UPGRADE_DRILL:-1}" != 0 ]; then
    say "trying $V on a copy of the backup"
    scripts/restore-drill.sh >> "$LOG" 2>&1 || failed image "the new version did not pass the restore drill on the backup just made"
  fi

  # 6 and 7.
  say "starting $V; the desk is away for some seconds"
  APP_VERSION="$V" $COMPOSE up -d --remove-orphans >> "$LOG" 2>&1 || failed started "the new version did not start (docker compose up)"
  reread_proxy "$before" "$new" || failed started "the proxy did not start again"
  if desk_answers "$V" "$WAIT"; then
    say "UPGRADED from $(short "$before") to $V. Every service runs, and the sign-in page and the health check answer through $VIA."
    say "To go back: scripts/upgrade.sh --back. To free the disk: docker image prune."
    exit 0
  fi
  failed started "after the upgrade, $PROBLEM"
}

main() {
  # Files git writes must stay readable by the containers that mount them: with a mask that
  # hides them from others, the proxy cannot read deploy/Caddyfile and the desk is unreachable.
  case "$(umask)" in *[4567]) umask 022 ;; esac
  if [ "${1:-}" = "--force" ]; then FORCE=1; shift; fi
  case "${1:-}" in
    --check) check_only ;;
    --back) back ;;
    -*) echo "usage: scripts/upgrade.sh [--force] [<bundle> [<branch>]] | --check | --back" >&2; exit 1 ;;
    *) upgrade "$@" ;;
  esac
}

# Read to its end before anything runs: an upgrade replaces this very file.
main "$@"; exit
