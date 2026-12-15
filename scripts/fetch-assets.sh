#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RELEASE="${1:-v1.0.3-build2}"
URL="${NUTSER_ASSETS_URL:-https://github.com/falls1r/nutser-studio/releases/download/${RELEASE}/build-assets.zip}"

if [ -f "$ROOT/src-tauri/nsis/makensis.exe" ] && [ -f "$ROOT/src-tauri/runtimes/win-x64/nutser.exe" ]; then
  echo "Build assets already present"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "Downloading $URL"
curl -fL "$URL" -o "$TMP/build-assets.zip"
if command -v unzip >/dev/null 2>&1; then
  unzip -q -o "$TMP/build-assets.zip" -d "$ROOT/src-tauri"
else
  python3 -m zipfile -e "$TMP/build-assets.zip" "$ROOT/src-tauri"
fi
echo "Build assets extracted to src-tauri"
