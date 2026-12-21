#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
# https://pip.pypa.io/en/stable/topics/secure-installs/
# https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/models/download-ggml-model.sh
# SHA256 from https://huggingface.co/ggerganov/whisper.cpp/blob/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.bin
base="$PWD/.studio/collectors"
mkdir -p "$base"
export HOME="$base" TMPDIR="$base"
model="$base/ggml-small.bin"
sha=1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b
verify() { test "$(shasum -a 256 < "$1" | cut -d' ' -f1)" = "$sha"; }
if ! test -f "$model" || ! verify "$model"; then
  part=$(mktemp "$base/model.XXXXXX")
  trap 'rm -f "$part"' EXIT
  curl -qfsSL --proto '=https' --max-time 600 -o "$part" https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.bin
  verify "$part" || { echo "Whisper checksum mismatch" >&2; exit 1; }
  mv "$part" "$model"
fi
echo "Whisper small multilingual SHA256 verified"
python3.15 -I -m venv "$base/venv"
py="$base/venv/bin/python"
"$py" -I -m pip --isolated --disable-pip-version-check install -q --no-cache-dir --only-binary=:all: --require-hashes -r collectors/requirements.txt
"$py" -I -m pip --isolated check
echo "Collector wheels verified (CPython 3.15, macOS arm64)"
# https://playwright.dev/python/docs/browsers#managing-browser-binaries
# Chromium headless shell revision 1260 in the pinned Playwright wheel.
browser="$base/browsers/chromium_headless_shell-1260"
sha=e83e1a940a6cda44cdc72a07c85da0452997723018761cf560de28cb7d3535c7
if ! test -x "$browser/chrome-headless-shell-mac-arm64/chrome-headless-shell"; then
  zip=$(mktemp "$base/chrome.XXXXXX")
  trap 'rm -f "$zip"' EXIT
  curl -qfsSL --proto '=https' --max-time 300 -o "$zip" https://storage.googleapis.com/chrome-for-testing-public/161.0.8219.4/mac-arm64/chrome-headless-shell-mac-arm64.zip
  verify "$zip" || { echo "Browser checksum mismatch" >&2; exit 1; }
  mkdir -p "$browser"
  unzip -oq "$zip" -d "$browser"
fi
echo "Chromium headless shell 161.0.8219.4 installed"
# Build the local Vision reader when the macOS developer tools are available.
mkdir -p "$base/bin"
if xcrun swiftc -module-cache-path "$base/swift-cache" collectors/frame-signals.swift -o "$base/bin/frame-signals"; then
  echo "Vision frame reader installed"
else
  echo "Vision unavailable. Face and text measurements will be missing."
fi
