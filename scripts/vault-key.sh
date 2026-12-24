#!/usr/bin/env bash
# Phase 431: changing the key of the password vault. The two steps that are done on the server;
# the step between them is done in the desk (Passwords > Vault key, "Seal everything with the key
# in use"). Run it in the desk's folder.
#
#   scripts/vault-key.sh status    which key sealed how much (short names and counts, never a key)
#   scripts/vault-key.sh change    step 1: a new key in VAULT_KEY, the present one kept beside it as
#                                  VAULT_KEY_PREVIOUS, the desk restarted. Shows the new key ONCE.
#   scripts/vault-key.sh finish    step 3: removes VAULT_KEY_PREVIOUS and restarts. Refuses while
#                                  any kept value still needs the previous key.
#
# Between "change" and "finish" everything opens: the new key seals what is written, the previous
# key still opens what it sealed. Take a backup before "change" and keep the PRESENT key with it:
# that backup, and every older one, opens only with that key.
#
# It never guesses: a settings line it cannot read exactly, a change already under way, or a desk
# that does not answer stops it before anything is written. The settings file as it was is kept
# beside it (.before-vault-key, readable by its owner only) until "finish".
set -euo pipefail
# The settings file holds every secret of the desk: what is written here is its owner's only.
umask 077

ENV_FILE="${ENV_FILE:-.env.deploy}"
COMPOSE="${COMPOSE:-docker compose --env-file $ENV_FILE -f docker-compose.prod.yml}"
KEPT="$ENV_FILE.before-vault-key"

say() { echo "[vault-key] $*"; }
fail() { echo "[vault-key] $*" >&2; exit 1; }

# The desk's own word on its keys, from the running web server (see src/lib/vault/cli.ts).
vault() { $COMPOSE exec -T web node_modules/.bin/tsx src/lib/vault/cli.ts "$@" < /dev/null; }

# The key on one NAME="..." line of the settings file; nothing when there is no such line or it
# is empty. A line that is not exactly a key (a comment after it, odd quoting, two such lines)
# stops the script: a key read wrongly here would be a key lost.
value_of() {
  local name="$1" count line
  count="$(grep -c "^$name=" "$ENV_FILE" || true)"
  [ "$count" -le 1 ] || fail "$ENV_FILE has $count lines that start with $name=. Leave one and run this again. Nothing was changed."
  line="$(grep "^$name=" "$ENV_FILE" | tr -d '\r' || true)"
  [ -n "$line" ] || return 0
  line="${line#"$name"=}"
  case "$line" in
    \"*\") line="${line#\"}"; line="${line%\"}" ;;
  esac
  [ -n "$line" ] || return 0
  printf '%s' "$line" | grep -Eq '^([A-Za-z0-9+/]{43}=|[0-9A-Fa-f]{64})$' \
    || fail "the $name line in $ENV_FILE is not a key this script can read: 32 bytes as base64 or 64 hex characters, with nothing after it. Nothing was changed."
  printf '%s' "$line"
}

# Writes the settings file anew, in one move: the VAULT_KEY line set to $1 (kept when $1 is
# empty), every VAULT_KEY_PREVIOUS line dropped, and one added for $2 when given. Everything else
# stays line for line. Then reads the result back: if it is not what was meant, the file as it
# was is put back.
rewrite() {
  local key="$1" previous="$2" tmp
  tmp="$(mktemp "$ENV_FILE.XXXXXX")"
  awk -v key="$key" '
    /^VAULT_KEY_PREVIOUS=/ { next }
    /^VAULT_KEY=/ && key != "" { print "VAULT_KEY=\"" key "\""; next }
    { print }' "$ENV_FILE" > "$tmp"
  [ -z "$previous" ] || printf 'VAULT_KEY_PREVIOUS="%s"\n' "$previous" >> "$tmp"
  chmod --reference="$ENV_FILE" "$tmp" 2> /dev/null || chmod 600 "$tmp"
  chown --reference="$ENV_FILE" "$tmp" 2> /dev/null || true
  cp -p "$ENV_FILE" "$tmp.was"
  mv -f "$tmp" "$ENV_FILE"
  local now_key now_previous
  now_key="$(value_of VAULT_KEY)" || true
  now_previous="$(value_of VAULT_KEY_PREVIOUS)" || true
  if [ "$now_key" != "${key:-$3}" ] || [ "$now_previous" != "$previous" ]; then
    mv -f "$tmp.was" "$ENV_FILE"
    fail "the settings file did not come out as meant, and was put back as it was. Nothing was changed."
  fi
  rm -f "$tmp.was"
}

restart() {
  say "restarting the desk's web server and worker"
  $COMPOSE up -d web worker
}

# Waits until the running desk reports the key state a step should lead to ($1: a pattern for the
# line that cli.ts "state" prints first).
wait_for_state() {
  local want="$1" i line
  for i in $(seq 1 40); do
    line="$(vault state 2> /dev/null | head -n 1 || true)"
    case "$line" in $want) return 0 ;; esac
    sleep 3
  done
  return 1
}

[ -f "$ENV_FILE" ] || fail "run this in the desk's folder: $ENV_FILE is not here"

case "${1:-}" in
  status)
    vault state
    ;;

  change)
    old="$(value_of VAULT_KEY)"
    previous="$(value_of VAULT_KEY_PREVIOUS)"
    [ -n "$old" ] || fail "the vault has no key yet, so there is none to change. Setting the first key is in the deployment guide, section Passwords."
    [ -z "$previous" ] || fail "a change of key is already under way: VAULT_KEY_PREVIOUS is set. Seal everything again in the desk (Passwords > Vault key), then run: scripts/vault-key.sh finish"
    # The desk must be up: it says whether a change may start, and it does the sealing afterwards.
    vault can-change || fail "no change of key was started. Nothing was changed."

    new="$(openssl rand -base64 32 2> /dev/null || head -c 32 /dev/urandom | base64)"
    printf '%s' "$new" | grep -Eq '^[A-Za-z0-9+/]{43}=$' || fail "could not make a new key. Nothing was changed."
    [ "$new" != "$old" ] || fail "the new key came out the same as the present one. Nothing was changed."

    cp -p "$ENV_FILE" "$KEPT"
    chmod 600 "$KEPT"
    rewrite "$new" "$old" ""
    echo
    say "The new key, shown ONCE. Write it down now, away from this server and away from its backups:"
    echo
    echo "    $new"
    echo
    say "The key before it stays in $ENV_FILE as VAULT_KEY_PREVIOUS until the change is finished."
    unset new old
    restart
    wait_for_state "key=* previous=[0-9a-f]*" \
      || fail "the desk did not come back holding both keys. Look at: $COMPOSE logs --tail 50 web. The settings file as it was is in $KEPT."
    vault state
    echo
    say "Next, in the desk: Passwords > Vault key. Unlock the vault and press \"Seal everything with the key in use\"."
    say "Then here: scripts/vault-key.sh finish"
    ;;

  finish)
    key="$(value_of VAULT_KEY)"
    previous="$(value_of VAULT_KEY_PREVIOUS)"
    [ -n "$previous" ] || fail "no change of key is under way: VAULT_KEY_PREVIOUS is not set. Nothing was changed."
    [ -n "$key" ] || fail "VAULT_KEY is not set. Nothing was changed."
    # Only the desk knows whether anything still needs the previous key.
    vault can-finish || fail "the previous key was NOT removed. Nothing was changed."

    rewrite "" "" "$key"
    unset key previous
    restart
    wait_for_state "key=* previous=none *" \
      || fail "the desk did not come back. Look at: $COMPOSE logs --tail 50 web. The settings file from before the change is in $KEPT."
    rm -f "$KEPT"
    vault state
    echo
    say "Done. Keep the OLD key with the backups made before this change, for as long as they are kept:"
    say "a restore from one of them needs it (put it in VAULT_KEY_PREVIOUS, then seal everything again)."
    ;;

  *)
    sed -n '2,18s/^# \{0,1\}//p' "$0"
    exit 2
    ;;
esac
