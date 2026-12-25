#!/usr/bin/env bash
# Release bundle: the code that goes to a server, as one file that `git clone` and `git pull`
# read like a remote (docs/SERVER-SETUP-AZURE.md, step 0 and "Later: upgrades").
#
#   scripts/release-bundle.sh            from master, into ../Servicedesk_SVNT-bundles
#   scripts/release-bundle.sh <branch>   from another branch
#
# The bundle carries the `release` branch only: one commit per release, each holding the source
# branch's files as they are, without the development history. Editor settings (.obsidian), the
# internal security reviews (docs/security) and the guides for people (docs/guides: large, and
# not used by the desk) stay out. It refuses a source whose files name other service desk products.
#
# Settings: RELEASE_DIR (where the bundle goes), RELEASE_TRAILER (lines added to the commit
# message, such as a Co-Authored-By line).
set -euo pipefail

SRC="${1:-master}"
OUT_DIR="${RELEASE_DIR:-../Servicedesk_SVNT-bundles}"
# Kept out of the release.
EXCLUDE=(.obsidian docs/security docs/guides)
# The product names a release must not carry, base64-encoded so this file does not carry them
# either. Decode it to read or change the list.
BANNED="$(printf '%s' 'bWFuYWdlID9lbmdpbmV8em9ob3xzZXJ2aWNlZGVzayA/cGx1c3xzZXJ2aWNlID9kZXNrIHBsdXN8KF58W15hLXpdKXppYShbXmEtel18JCl8c2Rwb25kZW1hbmR8c2RwID9jbG91ZHxzaXRlMjR4N3xhbmFseXRpY3MgcGx1c3xlbmRwb2ludCBjZW50cmFsfGRlc2t0b3AgY2VudHJhbA==' | base64 -d)"

cd "$(git rev-parse --show-toplevel)"
git rev-parse -q --verify "$SRC^{commit}" > /dev/null || { echo "[release] no branch or commit named $SRC" >&2; exit 2; }
src_hash="$(git rev-parse --short "$SRC")"

# The release's files: the source's tree without the excluded paths, built in a separate index
# so the working tree and the normal index are not touched.
index="$(git rev-parse --git-dir)/release-index"
trap 'rm -f "$index"' EXIT
GIT_INDEX_FILE="$index" git read-tree "$SRC"
GIT_INDEX_FILE="$index" git rm -r -q -f --cached --ignore-unmatch -- "${EXCLUDE[@]}" > /dev/null
tree="$(GIT_INDEX_FILE="$index" git write-tree)"

if git grep -I -q -i -E "$BANNED" "$tree" -- .; then
  echo "[release] refused: these files name another product; reword them first:" >&2
  git grep -I -l -i -E "$BANNED" "$tree" -- . | sed "s/^$tree://" >&2
  exit 1
fi

day="$(date +%Y-%m-%d)"
parent="$(git rev-parse -q --verify refs/heads/release || true)"
if [ -n "$parent" ] && [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
  echo "[release] the release branch already holds these files ($src_hash)"
else
  message="$(printf 'Release %s\n\nThe files of %s at %s.\n' "$day" "$SRC" "$src_hash")"
  [ -z "${RELEASE_TRAILER:-}" ] || message="$(printf '%s\n\n%s\n' "$message" "$RELEASE_TRAILER")"
  if [ -n "$parent" ]; then
    commit="$(printf '%s\n' "$message" | git commit-tree "$tree" -p "$parent")"
    git update-ref refs/heads/release "$commit" "$parent"
  else
    commit="$(printf '%s\n' "$message" | git commit-tree "$tree")"
    git update-ref refs/heads/release "$commit" 0000000000000000000000000000000000000000
  fi
  echo "[release] release branch: $(git log -1 --format='%h %s' release)"
fi

mkdir -p "$OUT_DIR"
bundle="$OUT_DIR/servicedesk-$day.bundle"
git bundle create -q "$bundle" release || { echo "[release] the bundle could not be written" >&2; exit 1; }
git bundle verify -q "$bundle" > /dev/null || { echo "[release] the bundle does not verify" >&2; exit 1; }
echo "[release] bundle: $bundle ($(git rev-list --count release) release commits)"
echo "[release] sha256: $(sha256sum "$bundle" | cut -d' ' -f1)"
echo "[release] on the server: git clone -b release <bundle> /opt/servicedesk, or scripts/upgrade.sh <bundle>"
