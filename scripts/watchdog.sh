#!/usr/bin/env bash
# Phase 396: watches the desk from the server itself, for what the desk cannot say about itself. Its
# own alerts come from the worker, so nobody hears when the worker, the database, the web server or
# the proxy is down, or when the server's disk is full. Install it once, from cron:
#
#   */5 * * * *  cd /opt/servicedesk && scripts/watchdog.sh >> backups/watchdog.log 2>&1
#
# It posts to WATCHDOG_URL (in .env.deploy): the address of a Teams Workflows webhook, the same one
# as in Setup > System status or another. A problem is posted when two runs in a row see it, and once
# more when it is over. It cannot tell when the whole server is down: an outside monitor does that
# (docs/DEPLOYMENT.md, section 8).
#
#   scripts/watchdog.sh --test    posts a test
#
# Settings (.env.deploy): WATCHDOG_URL, WATCHDOG_DISK_PERCENT (default 90).
set -euo pipefail
umask 077

setting() {
  local value="${!1-}"
  if [ -z "$value" ] && [ -f .env.deploy ]; then value="$(sed -n "s/^$1=//p" .env.deploy | tail -n 1 | tr -d "\"' \r")"; fi
  printf '%s' "$value"
}
url="$(setting WATCHDOG_URL)"
[[ "$url" == https://* ]] || { echo "[watchdog] WATCHDOG_URL is not set to an https:// address in .env.deploy" >&2; exit 2; }
limit="$(setting WATCHDOG_DISK_PERCENT)"; limit="${limit:-90}"
[[ "$limit" =~ ^[0-9]{1,3}$ ]] || { echo "[watchdog] WATCHDOG_DISK_PERCENT must be a number" >&2; exit 2; }
app="$(setting APP_URL)"; app="${app%/}"
host="${app#*://}"; host="${host%%/*}"
state="${WATCHDOG_STATE:-./backups/.watchdog}"

# post <title> <text> <colour>. The address goes in on standard input: arguments show in the process list.
post() {
  local clean title text
  clean() { printf '%s' "$1" | tr -d '\000-\037"\\' | cut -c1-600; }
  title="$(clean "$1")"; text="$(clean "$2")"
  printf 'url = "%s"\n' "$url" | curl -sS -m 20 -o /dev/null --fail -K - -H 'Content-Type: application/json' --data-binary \
    "{\"type\":\"message\",\"attachments\":[{\"contentType\":\"application/vnd.microsoft.card.adaptive\",\"contentUrl\":null,\"content\":{\"\$schema\":\"http://adaptivecards.io/schemas/adaptive-card.json\",\"type\":\"AdaptiveCard\",\"version\":\"1.4\",\"body\":[{\"type\":\"TextBlock\",\"text\":\"$title\",\"weight\":\"Bolder\",\"size\":\"Medium\",\"wrap\":true,\"color\":\"$3\"},{\"type\":\"TextBlock\",\"text\":\"$text\",\"wrap\":true}]}}]}"
}

if [ "${1:-}" = "--test" ]; then
  post "Test from the service desk's server" "The server's own watch on the service desk will post here." Default || { echo "[watchdog] the test could not be posted" >&2; exit 1; }
  echo "[watchdog] test posted"
  exit 0
fi

problems=""
# Through the proxy on this machine, as a visitor comes in: it answers 200 only while the proxy, the
# web server and the database work and the worker has run a job in the last ten minutes.
port=443; case "$app" in http://*) port=80 ;; esac; case "$host" in *:*) port="${host##*:}" ;; esac
code="$(curl -s -m 20 -o /dev/null -w '%{http_code}' --resolve "${host%%:*}:$port:127.0.0.1" "$app/api/health?worker=required" || true)"
[ "$code" = 200 ] || problems="The service desk does not work: its health check answers ${code:-nothing} instead of 200 (000: no answer)."
# The disks the containers and the backups are on.
root="$(docker info --format '{{.DockerRootDir}}' 2> /dev/null || true)"
used="$(df -P "${root:-/}" . 2> /dev/null | awk 'NR > 1 { sub("%", "", $5); if ($5 + 0 > m) m = $5 + 0 } END { print m + 0 }')"
if [ "$used" -ge "$limit" ]; then problems="${problems:+$problems }The server's disk is $used% full. The database stops when it is full."; fi

# The state: how many runs in a row saw a problem, and whether it was posted.
runs=0; told=0
if [ -f "$state" ] && [ ! -L "$state" ]; then read -r runs told < "$state" || true; fi
[[ "$runs" =~ ^[0-9]+$ ]] || runs=0; [[ "$told" =~ ^[01]$ ]] || told=0
save() { local tmp; tmp="$(mktemp "$state.XXXXXX")"; echo "$1 $2" > "$tmp"; mv -fT "$tmp" "$state"; }

if [ -n "$problems" ]; then
  runs=$((runs + 1))
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) [watchdog] $problems"
  if [ "$runs" -ge 2 ] && [ "$told" = 0 ]; then
    # Not posted: tried again at the next run.
    if post "Problem: service desk server" "$problems" Attention; then told=1; else echo "[watchdog] the problem could not be posted" >&2; fi
  fi
  save "$runs" "$told"
  exit 1
fi
if [ "$told" = 1 ]; then
  post "Resolved: service desk server" "The service desk works again and the server's disk has room." Good || { echo "[watchdog] the end of the problem could not be posted" >&2; exit 1; }
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) [watchdog] back to normal"
fi
save 0 0
