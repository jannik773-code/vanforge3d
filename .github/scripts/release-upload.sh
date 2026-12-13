#!/usr/bin/env bash
# Lädt Installer in die GitHub-Release "aktuell" hoch und ersetzt dabei die alten Dateien derselben Plattform.
# Aufruf: release-upload.sh <windows|mac> <dateien...>
set -euo pipefail
platform="$1"; shift
tag=aktuell
if ! gh release view "$tag" >/dev/null 2>&1; then
  gh release create "$tag" --prerelease --title "Aktueller Build" \
    --notes "Immer der neueste Build von main. Windows: *_Update.exe (klein) oder *_Vollversion.exe (offline). Mac: *.dmg (Apple Silicon + Intel)." \
    || gh release view "$tag" >/dev/null   # anderer Job war schneller
fi
case "$platform" in
  windows) pattern='\.(exe|msi)$' ;;
  mac)     pattern='\.dmg$' ;;
  *) echo "unbekannte Plattform $platform"; exit 1 ;;
esac
gh release view "$tag" --json assets -q '.assets[].name' | { grep -E "$pattern" || true; } | while read -r old; do
  gh release delete-asset "$tag" "$old" -y
done
gh release upload "$tag" "$@" --clobber
