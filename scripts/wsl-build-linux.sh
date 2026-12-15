#!/usr/bin/env bash
set -euxo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="/root/nutser-build"

export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y \
  build-essential curl file pkg-config libssl-dev libgtk-3-dev unzip \
  libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev \
  patchelf

if [ -f "$ROOT/scripts/fetch-assets.sh" ]; then
  bash "$ROOT/scripts/fetch-assets.sh" || true
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/^v//' | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

if [ ! -x "$HOME/.cargo/bin/cargo" ]; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
fi
. "$HOME/.cargo/env"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"
cd "$ROOT"
tar --exclude=./node_modules --exclude=./src-tauri/target --exclude=./dist -cf - . \
  | tar -xf - -C "$BUILD_DIR"

cd "$BUILD_DIR"
npm ci

# Build deb first (reliable), then AppImage (may require FUSE).
npm run tauri build -- --bundles deb
npm run tauri build -- --bundles appimage || true

mkdir -p "$ROOT/build/linux"
cp -v src-tauri/target/release/bundle/deb/*.deb "$ROOT/build/linux/" 2>/dev/null || true
cp -v src-tauri/target/release/bundle/appimage/*.AppImage "$ROOT/build/linux/" 2>/dev/null || true

ls -lah "$ROOT/build/linux"
