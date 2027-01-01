#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=release
if [[ "${1:-}" == --debug ]]; then mode=debug; fi
swift build -c "$mode"
bin=$(swift build -c "$mode" --show-bin-path)
if [[ ! -e .build/AppIcon.icns || Resources/Grain.png -nt .build/AppIcon.icns || Scripts/Icon.swift -nt .build/AppIcon.icns ]]; then
  mkdir -p .build/Xiaoman.iconset
  swift Scripts/Icon.swift
  iconutil -c icns .build/Xiaoman.iconset -o .build/AppIcon.icns
fi
out="$PWD/dist/Grain.app"
if [[ "$mode" == debug ]]; then out="$PWD/.build/Grain Debug.app";fi
temp=$(mktemp -d "$PWD/.build/package.XXXXXXXX")
trap 'rm -rf "$temp"' EXIT
app="$temp/Grain.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp Resources/Info.plist "$app/Contents"
if [[ "$mode" == debug ]]; then
  plutil -replace CFBundleIdentifier -string local.milo.GrainDebug "$app/Contents/Info.plist"
  plutil -replace CFBundleName -string "Grain Debug" "$app/Contents/Info.plist"
  plutil -replace CFBundleDisplayName -string "Grain Debug" "$app/Contents/Info.plist"
fi
cp "$bin/Xiaoman" "$bin/xiaoman-cli" "$app/Contents/MacOS/"
if [[ "$mode" == release ]]; then
  # Keep the unstripped binaries in SwiftPM's build directory for debugging.
  for executable in Xiaoman xiaoman-cli; do
    xcrun strip -S -x "$app/Contents/MacOS/$executable"
  done
fi
cp -R .build/AppIcon.icns Web Agent LICENSE Resources/ThirdPartyNotices.txt "$app/Contents/Resources/"
codesign --force --sign - --timestamp=none "$app/Contents/MacOS/xiaoman-cli"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict "$app"
mkdir -p "$(dirname "$out")"
if [[ -e "$out" ]]; then mv "$out" "$temp/previous.app";fi
mv "$app" "$out"
printf '已构建 %s\n' "$out"
