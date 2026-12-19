#!/usr/bin/env bash
# Uploads build outputs to a GitHub release, replacing older files of the same platform.
# Usage: release-upload.sh <tag> <windows|mac|browser> <files...>
set -euo pipefail
tag="$1"; platform="$2"; shift 2
case "$platform" in
  windows) pattern='\.(exe|msi)$' ;;
  mac)     pattern='\.dmg$' ;;
  browser) pattern='\.(html|zip)$' ;;
  *) echo "unknown platform: $platform" >&2; exit 1 ;;
esac
# The test job creates the release; wait briefly in case this job got here first
for _ in 1 2 3 4 5 6; do gh release view "$tag" >/dev/null 2>&1 && break; sleep 10; done
gh release view "$tag" --json assets -q '.assets[].name' | { grep -E "$pattern" || true; } | while read -r old; do
  gh release delete-asset "$tag" "$old" -y
done
gh release upload "$tag" "$@" --clobber
