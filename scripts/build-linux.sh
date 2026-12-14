#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-$(rustc -vV | sed -n 's/^host: //p')}"
cd "$ROOT"

# Зависимости Tauri (Debian/Ubuntu):
#   sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev \
#     librsvg2-dev patchelf libssl-dev libgtk-3-dev
npm ci
npm run tauri build -- --target "$TARGET" --bundles deb,appimage
