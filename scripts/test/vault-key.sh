#!/usr/bin/env bash
# Phase 431: scripts/vault-key.sh, tried in a throwaway Linux container with a stand-in for
# docker compose (the desk's own answers, "state", "can-change" and "can-finish", come from files
# the cases set). What is tried is what the script does to the settings file: it must never lose
# a key, and must stop before writing whenever it cannot be sure.
# Run by src/lib/phase431.int.test.ts; never on a server: it writes under /srv.
#   docker run --rm --network none -v <scripts>:/in:ro node:24-bookworm-slim bash /in/test/vault-key.sh /in
# Prints "ok <case>" or "not ok <case>" for each.
set -u
[ -f /.dockerenv ] || { echo "only inside a container" >&2; exit 2; }
IN="${1:-/in}"
W=/srv/w; D=$W/desk
mkdir -p $W/bin $D
tr -d '\r' < "$IN/vault-key.sh" > $W/vault-key.sh

cat > $W/bin/compose <<'STUB'
#!/usr/bin/env bash
W=/srv/w
echo "$*" >> $W/calls
case "$*" in
  *"cli.ts state") cat $W/state ;;
  *"cli.ts can-change") [ "$(cat $W/canchange)" = yes ] || { echo "the desk says no" >&2; exit 1; } ;;
  *"cli.ts can-finish") [ "$(cat $W/canfinish)" = yes ] || { echo "3 kept values still need sealing again" >&2; exit 1; } ;;
  "up -d web worker")
    # The desk comes back holding what the settings file now says.
    if grep -q '^VAULT_KEY_PREVIOUS=..' $W/desk/.env.deploy; then echo "key=aaaaaaaa previous=bbbbbbbb total=5 current=0 previous_sealed=5 older=0 unreadable=0" > $W/state
    else echo "key=aaaaaaaa previous=none total=5 current=5 previous_sealed=0 older=0 unreadable=0" > $W/state; fi ;;
esac
STUB
chmod +x $W/bin/compose

# 32 bytes, as a key is.
OLD="$(printf %s "old-key-old-key-old-key-old-key-" | base64)"
HEX="0123456789abcdef0123456789ABCDEF0123456789abcdef0123456789abcdef"
run() { ( cd $D && COMPOSE=$W/bin/compose bash $W/vault-key.sh "$@" ) > $W/out 2> $W/err; echo $? > $W/code; }
fresh() { # $1: the settings file's text
  rm -f $D/.env.deploy* $W/calls; printf '%b' "$1" > $D/.env.deploy; chmod 640 $D/.env.deploy
  echo yes > $W/canchange; echo yes > $W/canfinish
  echo "key=bbbbbbbb previous=none total=5 current=5 previous_sealed=0 older=0 unreadable=0" > $W/state
  cp $D/.env.deploy $W/before
}
key_of() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p" $D/.env.deploy | tr -d '\r'; }
same() { cmp -s $D/.env.deploy $W/before; }
ok() { echo "ok $1"; }
no() { echo "not ok $1"; sed 's/^/    /' $W/out $W/err 2> /dev/null | head -n 20; }
check() { if eval "$2"; then ok "$1"; else no "$1"; fi; }

# 1. A change: a new key in, the present one beside it, everything else as it was.
fresh 'DOMAIN="desk.example"\nVAULT_KEY="'$OLD'"\nSEED_ADMIN_EMAIL="a@example.com"\n'
run change
new="$(key_of VAULT_KEY)"
check "change puts a new key in and keeps the present one as the previous key" \
  '[ "$(cat $W/code)" = 0 ] && [ "$(key_of VAULT_KEY_PREVIOUS)" = "$OLD" ] && [ -n "$new" ] && [ "$new" != "$OLD" ] && printf %s "$new" | grep -Eq "^[A-Za-z0-9+/]{43}=\$"'
check "change leaves every other line, and one line for each key" \
  '[ "$(grep -c "^DOMAIN=\"desk.example\"\$" $D/.env.deploy)" = 1 ] && [ "$(grep -c "^SEED_ADMIN_EMAIL=" $D/.env.deploy)" = 1 ] && [ "$(grep -c "^VAULT_KEY=" $D/.env.deploy)" = 1 ] && [ "$(grep -c "^VAULT_KEY_PREVIOUS=" $D/.env.deploy)" = 1 ] && [ "$(wc -l < $D/.env.deploy)" = 4 ]'
check "change shows the new key once, and never the old one" '[ "$(grep -c -- "$new" $W/out)" = 1 ] && ! grep -q -- "$OLD" $W/out $W/err'
check "change keeps the settings file as it was, for its owner only, and the file's own mode" \
  'cmp -s $D/.env.deploy.before-vault-key $W/before && [ "$(stat -c %a $D/.env.deploy.before-vault-key)" = 600 ] && [ "$(stat -c %a $D/.env.deploy)" = 640 ]'
check "change asks the desk first, then restarts it" '[ "$(grep -n "can-change" $W/calls | cut -d: -f1 | head -n1)" -lt "$(grep -n "^up -d web worker" $W/calls | cut -d: -f1)" ]'

# 2. A second change before the first is finished would throw away the key the values still need.
cp $D/.env.deploy $W/before
run change
check "a change is refused while one is under way" '[ "$(cat $W/code)" != 0 ] && same && grep -q "already under way" $W/err'

# 3. Finish, while values still need the previous key: refused.
echo no > $W/canfinish
run finish
check "finish is refused while the desk says values still need the previous key" '[ "$(cat $W/code)" != 0 ] && same && grep -q "NOT removed" $W/err'

# 4. Finish, once nothing needs it.
echo yes > $W/canfinish
run finish
check "finish removes the previous key and keeps the key in use" \
  '[ "$(cat $W/code)" = 0 ] && [ "$(key_of VAULT_KEY)" = "$new" ] && ! grep -q "^VAULT_KEY_PREVIOUS" $D/.env.deploy && [ "$(wc -l < $D/.env.deploy)" = 3 ] && [ ! -e $D/.env.deploy.before-vault-key ]'
run finish
check "finish with no change under way does nothing" '[ "$(cat $W/code)" != 0 ] && grep -q "no change of key is under way" $W/err'

# 5. The desk says a change may not start (a value names a key the server does not hold).
fresh 'VAULT_KEY="'$OLD'"\n'
echo no > $W/canchange
run change
check "change is refused when the desk says no" '[ "$(cat $W/code)" != 0 ] && same && [ ! -e $D/.env.deploy.before-vault-key ]'

# 6. Lines the script cannot read exactly: stop, write nothing.
fresh 'VAULT_KEY="'$OLD'" # the vault\n'
run change
check "a key line with a comment after it is refused" '[ "$(cat $W/code)" != 0 ] && same && grep -q "not a key this script can read" $W/err'
fresh 'VAULT_KEY="'$OLD'"\nVAULT_KEY="'$OLD'"\n'
run change
check "two key lines are refused" '[ "$(cat $W/code)" != 0 ] && same && grep -q "2 lines" $W/err'
fresh 'DOMAIN="x"\nVAULT_KEY=""\n'
run change
check "an empty key is refused: there is nothing to change" '[ "$(cat $W/code)" != 0 ] && same && grep -q "no key yet" $W/err'
fresh 'DOMAIN="x"\n'
run change
check "no key line is refused" '[ "$(cat $W/code)" != 0 ] && same'
fresh 'VAULT_KEY="'$OLD'"\nVAULT_KEY_PREVIOUS="short"\n'
run change
check "a previous key that is not a key is refused" '[ "$(cat $W/code)" != 0 ] && same'

# 7. Spellings that are fine: no quotes, Windows line ends, no last line end, a hex key, an empty previous line.
fresh 'DOMAIN="x"\r\nVAULT_KEY='$OLD'\r\nVAULT_KEY_PREVIOUS=""\r\nLAST="y"'
run change
check "an unquoted key in a file with Windows line ends and no last line end is changed whole" \
  '[ "$(cat $W/code)" = 0 ] && [ "$(key_of VAULT_KEY_PREVIOUS)" = "$OLD" ] && [ "$(key_of VAULT_KEY)" != "$OLD" ] && [ "$(grep -c "^VAULT_KEY_PREVIOUS=" $D/.env.deploy)" = 1 ] && grep -q "^LAST=\"y\"\$" $D/.env.deploy && grep -q "^DOMAIN=" $D/.env.deploy'
fresh 'VAULT_KEY="'$HEX'"\n'
run change
check "a hex key is kept as the previous key, letter for letter" '[ "$(cat $W/code)" = 0 ] && [ "$(key_of VAULT_KEY_PREVIOUS)" = "$HEX" ]'

# 8. Status only asks the desk.
fresh 'VAULT_KEY="'$OLD'"\n'
run status
check "status prints the desk's own count and writes nothing" '[ "$(cat $W/code)" = 0 ] && same && grep -q "key=bbbbbbbb" $W/out && ! grep -q "^up " $W/calls'
run
check "without a step it explains itself and writes nothing" '[ "$(cat $W/code)" = 2 ] && same && grep -q "vault-key.sh change" $W/out'
