#!/usr/bin/env bash
# Creates or updates the GitHub release that receives the build outputs.
# Usage: release-prepare.sh <tag> <version>
#   nightly -> pre-release; the tag is moved to the current commit on every run
#   v*      -> regular release; notes are taken from the matching CHANGELOG.md section
set -euo pipefail
tag="$1"; version="$2"
repo="${GITHUB_REPOSITORY:?}"; sha="${GITHUB_SHA:?}"

if [[ "$tag" == nightly ]]; then
  notes="Latest build of \`main\` ($version, ${sha:0:7}). Not a stable release.

Windows: \`*_Update.exe\` (small) or \`*_Vollversion.exe\` (offline) or \`.msi\`. Mac: \`.dmg\` (Apple Silicon + Intel). Browser: \`VanForge3D.html\` (one file, open by double-click) or \`VanForge3D-Browser.zip\` (models in a separate folder)."
  if gh api "repos/$repo/git/refs/tags/nightly" >/dev/null 2>&1; then
    gh api -X PATCH "repos/$repo/git/refs/tags/nightly" -f sha="$sha" -F force=true >/dev/null
  fi
  if gh release view nightly >/dev/null 2>&1; then
    gh release edit nightly --prerelease --title "Nightly $version" --notes "$notes"
  else
    gh release create nightly --target "$sha" --prerelease --title "Nightly $version" --notes "$notes"
  fi
else
  # Section between "## [x.y.z]" and the next "## [" heading
  notes="$(awk -v v="${tag#v}" '/^## \[/{p = index($0, "[" v "]") > 0; next} p' CHANGELOG.md)"
  [[ -n "$notes" ]] || notes="See CHANGELOG.md."
  gh release view "$tag" >/dev/null 2>&1 || gh release create "$tag" --verify-tag --title "VanForge 3D $tag" --notes "$notes"
fi
