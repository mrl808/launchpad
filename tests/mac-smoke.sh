#!/bin/bash
# Próba na Macu: podpis, procesor i uruchomienie. Użycie: mac-smoke.sh <plik.dmg> <arm64|x86_64> [--no-run]
set -euo pipefail
dir=$(mktemp -d)
hdiutil attach "$1" -mountpoint "$dir/dmg" -nobrowse -quiet
cp -R "$dir/dmg/Launchpad Studio.app" "$dir/"
hdiutil detach "$dir/dmg" -quiet
app="$dir/Launchpad Studio.app"
codesign --verify --deep --strict "$app"
for f in "$app/Contents/MacOS/Launchpad Studio" "$app/Contents/Resources/app.asar.unpacked/node_modules/audify/build/Release/audify.node"; do
  test "$(lipo -archs "$f")" = "$2" || { echo "BŁĄD: zły procesor w $f"; exit 1; }
done
echo "Podpis i procesor $2: dobrze"
[ "${3:-}" = --no-run ] || node "$(dirname "$0")/smoke.mjs" "$app/Contents/MacOS/Launchpad Studio"
