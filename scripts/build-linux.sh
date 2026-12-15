#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-$(rustc -vV | sed -n 's/^host: //p')}"
cd "$ROOT"

# Tauri dependencies (Debian/Ubuntu):
#   sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
#     librsvg2-dev patchelf libssl-dev libgtk-3-dev unzip
if [ -f "$ROOT/scripts/fetch-assets.sh" ]; then
  bash "$ROOT/scripts/fetch-assets.sh" || true
fi
npm ci
npm run tauri build -- --target "$TARGET" --bundles deb,appimage
