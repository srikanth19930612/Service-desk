#!/usr/bin/env bash
# Checks that package-lock.json installs on Linux, as the image build's `npm ci` does, before a
# production build. npm on Windows can drop packages only Linux needs from the lock file (it
# happened with @emnapi), and the build then fails on the server.
#
#   scripts/check-lockfile.sh
#
# To repair a lock file it rejects, regenerate it on Linux:
#   docker run --rm -v "$PWD:/w" -w /w node:24-bookworm-slim npm install --package-lock-only --ignore-scripts
set -euo pipefail
cd "$(dirname "$0")/.."
# Git Bash on Windows: a Windows path for Docker, and no path rewriting of the arguments.
here="$(pwd -W 2>/dev/null || pwd)"
export MSYS_NO_PATHCONV=1
# Only the two files, read-only: nothing on this machine is changed.
docker run --rm \
  -v "$here/package.json:/w/package.json:ro" \
  -v "$here/package-lock.json:/w/package-lock.json:ro" \
  -w /w node:24-bookworm-slim \
  npm ci --dry-run --ignore-scripts --no-audit --no-fund >/dev/null
echo "[lockfile] package-lock.json installs on Linux."
