#!/usr/bin/env bash
# Phase 395: tries scripts/upgrade.sh in a throwaway Linux container, with stand-ins for git, docker,
# docker compose, curl, the backup and the restore drill. Run by src/lib/upgrade-script.int.test.ts;
# never on a server: it writes under /srv.
#   docker run --rm --network none -v <scripts>:/in:ro node:24-bookworm-slim bash /in/test/upgrade.sh /in
# Prints "ok <case>" or "not ok <case>" for each.
set -u
[ -f /.dockerenv ] || { echo "only inside a container" >&2; exit 2; }
IN="${1:-/in}"
W=/srv/w; S=$W/scripts; D=$W/desk; T=$W/st
mkdir -p $W/bin $S
for f in "$IN"/*.sh; do tr -d '\r' < "$f" > "$S/${f##*/}"; done
# The version the desk runs (A) and the new one (B).
A=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; B=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb

# What the stand-ins know is in $T: head (the code here), running (the version the containers run),
# image_latest and image_kept (what the two image names point at), calls, and one file per fault.
cat > $W/bin/git <<'STUB'
#!/usr/bin/env bash
T=/srv/w/st; A=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; B=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
case "$1 ${2:-} ${3:-}" in
  "status --porcelain "* | "status --short "*) cat $T/dirty 2> /dev/null; exit 0 ;;
  "bundle verify -q") [ ! -f $T/bad_bundle ]; exit ;;
  "fetch -q "*) if [ -n "${3:-}" ]; then cat "$3" > $T/fetch_head; else cat $T/upstream > $T/fetch_head 2> /dev/null; fi; exit 0 ;;
  "rev-parse FETCH_HEAD "*) cat $T/fetch_head; exit ;;
  "rev-parse HEAD "*) cat $T/head; exit ;;
  "rev-parse --short "*) x="$3"; [ "$x" = HEAD ] && x="$(cat $T/head)"; echo "${x:0:7}"; exit 0 ;;
  "rev-parse -q --verify")
    case "$4" in
      "@{u}") cat $T/upstream 2> /dev/null; exit ;;
      *) x="${4%^\{commit\}}"; for h in $A $B; do [[ ${#x} -ge 7 && $h == "$x"* ]] && { echo $h; exit 0; }; done; exit 1 ;;
    esac ;;
  "merge-base --is-ancestor "*) [ ! -f $T/diverged ]; exit ;;
  "diff --quiet "*) [ ! -f $T/proxy_file_differs ]; exit ;;
  "diff --name-only "*) cat $T/new_migrations 2> /dev/null; exit 0 ;;
  "merge -q --ff-only")
    echo "$4" > $T/head; echo merge >> $T/calls
    # A new version brings a new scripts/upgrade.sh, written over the one that is running.
    if [ -f $T/replace_script ]; then echo 'echo "the new file ran"; exit 9' > scripts/upgrade.sh; fi
    exit 0 ;;
  "describe --always --dirty") x="$(cat $T/head)"; echo "${x:0:7}"; exit 0 ;;
  "branch --show-current "*) echo release; exit 0 ;;
  "checkout -q -B") echo "$5" > $T/head; echo checkout >> $T/calls; exit 0 ;;
esac
echo "git stand-in: $*" >&2; exit 97
STUB

cat > $W/bin/compose <<'STUB'
#!/usr/bin/env bash
T=/srv/w/st; run="$(cat $T/running)"
case "$*" in
  "config --services") [ -f $T/own_proxy ] || echo caddy; printf '%s\n' db db-role migrate web worker ;;
  "ps -a --format "*)
    proxy=running; { [ -f $T/all_broken ] || grep -qx "$run" $T/proxy_down 2> /dev/null; } && proxy=restarting
    step=0; grep -qx "$run" $T/bad_migration 2> /dev/null && step=1
    printf 'db|running|healthy|0\ndb-role|exited||0\nmigrate|exited||%s\nweb|running|healthy|0\nworker|running||0\n' "$step"
    [ -f $T/own_proxy ] || printf 'caddy|%s||0\n' "$proxy" ;;
  "ps -aq") printf 'c1\nc2\n' ;;
  "ps -q web") echo webid ;;
  "exec -T web sh -c "*) printf %s "$run" ;;
  "restart caddy") echo restart-proxy >> $T/calls ;;
  "build")
    echo "build:${APP_VERSION:-}" >> $T/calls
    [ -f $T/fail_build ] && exit 1
    echo "${APP_VERSION:-}" > $T/image_latest ;;
  "up -d --remove-orphans")
    image="$(cat $T/image_latest)"; echo "up:$image" >> $T/calls
    grep -qx "$image" $T/fail_up 2> /dev/null && exit 1
    [ -f $T/stale_up ] || echo "$image" > $T/running
    [ -f $T/break_on_up ] && : > $T/all_broken ;;
esac
exit 0
STUB

cat > $W/bin/docker <<'STUB'
#!/usr/bin/env bash
T=/srv/w/st
case "$1 ${2:-}" in
  "inspect -f")
    case "$3" in
      *Image*) echo "img:$(cat $T/running)" ;;
      *RestartCount*)
        n=0
        if grep -qx "$(cat $T/running)" $T/loop 2> /dev/null; then n=$(( $(cat $T/count 2> /dev/null || echo 0) + 1 )); echo $n > $T/count; fi
        printf '/web=0\n/caddy=%s\n' "$n" ;;
    esac ;;
  "tag "*)
    case "$2" in img:*) v="${2#img:}" ;; servicedesk:latest) v="$(cat $T/image_latest)" ;; servicedesk:before-upgrade) v="$(cat $T/image_kept)" ;; *) exit 1 ;; esac
    case "$3" in servicedesk:latest) echo "$v" > $T/image_latest ;; servicedesk:before-upgrade) echo "$v" > $T/image_kept ;; esac ;;
  "image inspect") [ -f $T/image_kept ]; exit ;;
esac
exit 0
STUB

cat > $W/bin/curl <<'STUB'
#!/usr/bin/env bash
T=/srv/w/st; run="$(cat $T/running)"; url=""; own=0
for a in "$@"; do [ "$a" = --resolve ] && own=1; url="$a"; done
echo "$*" >> $T/curls
if [ -f $T/all_broken ] || grep -qx "$run" $T/proxy_down 2> /dev/null; then printf '\n000'; exit 7; fi
if [ -f $T/no_way_round ] && [ $own = 0 ]; then printf '\n000'; exit 7; fi
case "$url" in
  */login) printf '<form>\n</form>\n\n200' ;;
  */api/health*)
    if grep -qx "$run" $T/worker_late 2> /dev/null; then printf '{"status":"degraded","worker":"late"}\n503'
    else printf '{"status":"ok","worker":"ok"}\n200'; fi ;;
  *) printf '\n404' ;;
esac
STUB
chmod +x $W/bin/*
export PATH="$W/bin:$PATH" COMPOSE=compose

fresh() {
  cd /; rm -rf $D $T; mkdir -p $D/scripts $D/deploy $T; cd $D || exit 1
  : > docker-compose.prod.yml; printf 'APP_URL="https://desk.example.com"\r\n' > .env.deploy; chmod 600 .env.deploy
  echo ":80" > deploy/Caddyfile
  cp $S/upgrade.sh scripts/upgrade.sh
  printf '#!/usr/bin/env bash\necho backup >> %s/calls\n[ -f %s/fail_backup ] && exit 1\nmkdir -p backups; : > backups/db-20270101T000000Z.dump\n' $T $T > scripts/backup.sh
  printf '#!/usr/bin/env bash\necho "drill:$(cat %s/image_latest)" >> %s/calls\n[ ! -f %s/fail_drill ]\n' $T $T $T > scripts/restore-drill.sh
  chmod +x scripts/*.sh
  echo $A > $T/head; echo aaaaaaa > $T/running; echo aaaaaaa > $T/image_latest; echo $B > $W/new.bundle; : > $T/calls
  unset UPGRADE_DRILL; export UPGRADE_WAIT=0 UPGRADE_SETTLE=0 UPGRADE_MIN_FREE_GB=0
  umask 022
}
# run <arguments>: the script's exit code; what it said is in $W/out.
run() { bash scripts/upgrade.sh "$@" > $W/out 2>&1; echo $?; }
# The code here, the version running, and what was called, in order.
now() { echo "$(cut -c1-7 $T/head) $(cat $T/running) $(tr '\n' ' ' < $T/calls)"; }
said() { grep -c -- "$1" $W/out; }
check() { if [ "$2" = "$3" ]; then echo "ok $1"; else echo "not ok $1: got '$2', expected '$3'"; sed 's/^/#   /' $W/out | tail -n 8; fi; }
GOOD="bbbbbbb bbbbbbb backup merge build:bbbbbbb drill:bbbbbbb up:bbbbbbb "
UNTOUCHED="aaaaaaa aaaaaaa "

fresh; code=$(run $W/new.bundle)
check "an upgrade backs up, builds, tries the copy, starts and checks" "$code $(now)" "0 $GOOD"
check "it says so, and how to go back" "$(said 'UPGRADED from aaaaaaa to bbbbbbb') $(said 'scripts/upgrade.sh --back')" "1 1"
check "it keeps the version, the settings and the image to go back to" "$(cut -c1-7 backups/upgrade/version) $(cmp -s backups/upgrade/env .env.deploy && echo same) $(stat -c %a backups/upgrade/env backups/upgrade | tr '\n' ' ')$(cat $T/image_kept) $(cat backups/upgrade/backup)" "aaaaaaa same 600 700 aaaaaaa backups/db-20270101T000000Z.dump"
check "it asks for the pages at the public address, the certificate checked" "$(grep -c -- ' -k ' $T/curls) $(grep -c 'https://desk.example.com/login$' $T/curls) $(grep -c 'https://desk.example.com/api/health?worker=required$' $T/curls) $(grep -c -- '--resolve' $T/curls)" "0 4 4 0"
check "the log holds what was said" "$(grep -c 'UPGRADED' backups/upgrade/upgrade-*.log) $(stat -c %a backups/upgrade/upgrade-*.log)" "1 600"

code=$(run --back)
check "going back later puts the code and the image back and starts them" "$code $(now) $(said 'WENT BACK')" "0 aaaaaaa aaaaaaa backup merge build:bbbbbbb drill:bbbbbbb up:bbbbbbb checkout up:aaaaaaa  1"

fresh; echo $A > $W/new.bundle; code=$(run $W/new.bundle)
check "nothing new: nothing is done" "$code $(now) $(said 'nothing new')" "0 $UNTOUCHED 1"
fresh; echo $B > $T/upstream; code=$(run)
check "without a bundle it follows the repository" "$code $(now)" "0 $GOOD"
fresh; code=$(run)
check "no bundle and no repository: nothing is done" "$code $(now) $(said 'name a bundle')" "1 $UNTOUCHED 1"

fresh; : > $T/fail_backup; code=$(run $W/new.bundle)
check "no upgrade without a backup" "$code $(now) $(said 'THE BACKUP FAILED')" "1 aaaaaaa aaaaaaa backup  1"
fresh; echo " M docker-compose.prod.yml" > $T/dirty; code=$(run $W/new.bundle)
check "nor with files changed on the server" "$code $(now) $(said 'were changed here')" "1 $UNTOUCHED 1"
fresh; : > $T/diverged; code=$(run $W/new.bundle)
check "nor to a version that does not continue this one" "$code $(now) $(said 'does not continue')" "1 $UNTOUCHED 1"
fresh; : > $T/bad_bundle; code=$(run $W/new.bundle)
check "nor from a damaged bundle" "$code $(now) $(said 'does not verify')" "1 $UNTOUCHED 1"
fresh; export UPGRADE_MIN_FREE_GB=99999999; code=$(run $W/new.bundle)
check "nor with a full disk" "$code $(now) $(said 'GB free here')" "1 $UNTOUCHED 1"
fresh; echo aaaaaaa > $T/proxy_down; code=$(run $W/new.bundle)
check "nor when the desk is not well before" "$code $(now) $(said 'does not pass its checks now')" "1 $UNTOUCHED 1"
code=$(run --force $W/new.bundle)
check "unless told to go on" "$code $(now)" "0 $GOOD"

fresh; : > $T/fail_build; code=$(run $W/new.bundle)
check "a build that fails leaves the desk running and puts the code back" "$code $(now) $(cat $T/image_latest) $(said 'NOT UPGRADED')" "1 aaaaaaa aaaaaaa backup merge build:bbbbbbb checkout  aaaaaaa 1"
fresh; : > $T/fail_drill; code=$(run $W/new.bundle)
check "so does a new version that fails on the copy of the backup" "$code $(now) $(cat $T/image_latest) $(said 'did not pass the restore drill')" "1 aaaaaaa aaaaaaa backup merge build:bbbbbbb drill:bbbbbbb checkout  aaaaaaa 1"
fresh; export UPGRADE_DRILL=0; code=$(run $W/new.bundle)
check "the copy can be left out" "$code $(now)" "0 bbbbbbb bbbbbbb backup merge build:bbbbbbb up:bbbbbbb "

WENT_BACK="1 aaaaaaa aaaaaaa backup merge build:bbbbbbb drill:bbbbbbb up:bbbbbbb checkout up:aaaaaaa "
fresh; echo bbbbbbb > $T/proxy_down; code=$(run $W/new.bundle)
check "a proxy that does not come up: the old version is started again" "$code $(now) $(said 'WENT BACK') $(said 'caddy is restarting') $(said 'brought no migrations')" "$WENT_BACK 1 1 1"
fresh; echo bbbbbbb > $T/proxy_down; printf 'prisma/migrations/20270101_a/migration.sql\nprisma/migrations/20270102_b/migration.sql\nprisma/migrations/20270102_b/notes.md\n' > $T/new_migrations; code=$(run $W/new.bundle)
check "it says when the old version now runs on the new version's migrations, and names the backup" "$code $(now) $(said 'which brings 2 migrations') $(said "new version's 2 migrations stay") $(said 'backups/db-20270101T000000Z.dump')" "$WENT_BACK 1 1 1"
fresh; echo bbbbbbb > $T/loop; code=$(run $W/new.bundle)
check "so is it when a service keeps restarting" "$code $(now) $(said 'keeps restarting')" "$WENT_BACK 1"
fresh; echo bbbbbbb > $T/worker_late; code=$(run $W/new.bundle)
check "or the health check does not answer well" "$code $(now) $(said 'the health check answers 503')" "$WENT_BACK 1"
fresh; echo bbbbbbb > $T/bad_migration; code=$(run $W/new.bundle)
check "or a migration did not end well" "$code $(now) $(said 'the migrate step did not end well')" "$WENT_BACK 1"
fresh; echo bbbbbbb > $T/fail_up; code=$(run $W/new.bundle)
check "or the new version does not start" "$code $(now) $(said 'did not start')" "1 aaaaaaa aaaaaaa backup merge build:bbbbbbb drill:bbbbbbb up:bbbbbbb checkout up:aaaaaaa  1"
fresh; : > $T/stale_up; code=$(run $W/new.bundle)
check "or the desk still runs the old version" "$code $(cut -c1-7 $T/head) $(said 'web runs version aaaaaaa, not bbbbbbb')" "1 aaaaaaa 1"
fresh; : > $T/break_on_up; code=$(run $W/new.bundle)
check "a desk that stays away after going back needs a person, and the backup is named" "$code $(cut -c1-7 $T/head) $(said 'THE DESK DOES NOT ANSWER') $(said 'backups/db-20270101T000000Z.dump')" "2 aaaaaaa 1 1"

fresh; : > $T/no_way_round; code=$(run $W/new.bundle)
check "a server that cannot reach its own address asks its proxy under the public name" "$code $(now) $(grep -c -- '--resolve desk.example.com:443:127.0.0.1 https://desk.example.com/login$' $T/curls) $(said 'the proxy on this server')" "0 $GOOD 4 1"
fresh; printf 'APP_URL=https://desk.localhost:8443/\n' > .env.deploy; : > $T/no_way_round; code=$(run $W/new.bundle)
check "a name and port on this computer are read from APP_URL" "$code $(grep -c -- ' -k .*--resolve desk.localhost:8443:127.0.0.1 --resolve desk.localhost:443:127.0.0.1 https://desk.localhost:8443/login$' $T/curls)" "0 4"
fresh; : > $T/own_proxy; : > $T/proxy_file_differs; code=$(run $W/new.bundle)
check "an installation behind its own proxy has no caddy to look for" "$code $(now)" "0 $GOOD"

fresh; : > $T/proxy_file_differs; code=$(run $W/new.bundle)
check "a new version with other proxy settings: the proxy is started again to read them" "$code $(now)" "0 ${GOOD}restart-proxy "
code=$(run --back)
check "and again when going back" "$code $(now)" "0 aaaaaaa aaaaaaa backup merge build:bbbbbbb drill:bbbbbbb up:bbbbbbb restart-proxy checkout up:aaaaaaa restart-proxy "
fresh; echo $B > $T/head; code=$(run $W/new.bundle)
check "code pulled by hand: the version to go back to is the one the desk runs" "$code $(now) $(cut -c1-7 backups/upgrade/version)" "0 bbbbbbb bbbbbbb backup build:bbbbbbb drill:bbbbbbb up:bbbbbbb  aaaaaaa"
fresh; : > $T/replace_script; code=$(run $W/new.bundle)
check "the new version's own upgrade.sh, written over this one, does not disturb it" "$code $(now) $(said 'the new file ran')" "0 $GOOD 0"
fresh; chmod 600 deploy/Caddyfile; umask 077; code=$(run $W/new.bundle); umask 022
check "the proxy's file is made readable again, and files are not written for their owner only" "$code $(stat -c %a deploy/Caddyfile) $(said 'could be read by its owner only')" "0 604 1"

fresh; code=$(run --check)
check "the checks alone change nothing" "$code $(now) $(said 'ok: every service runs') $(ls backups 2> /dev/null | wc -l)" "0 $UNTOUCHED 1 0"
fresh; echo aaaaaaa > $T/proxy_down; code=$(run --check)
check "and say what is wrong" "$code $(now) $(said 'NOT WELL: caddy is restarting')" "1 $UNTOUCHED 1"
fresh; code=$(run --back)
check "nothing kept: nothing to go back to" "$code $(now) $(said 'nothing is kept')" "1 $UNTOUCHED 1"
fresh; code=$(run --what)
check "a word it does not know: nothing is done" "$code $(now) $(said 'usage:')" "1 $UNTOUCHED 1"
