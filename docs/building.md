# Building and releasing

## CI (`.github/workflows/build.yml`)

| Trigger | What happens |
|---|---|
| Pull request | Typecheck, unit tests, browser build; Windows and Mac builds; small artifacts only (kept 2 days) |
| Push to `main` | Same builds; all installers, `VanForge3D.html` and `VanForge3D-Browser.zip` replace the assets of the `nightly` pre-release |
| Tag `v*` (e.g. `v0.2.0`) | Same builds; a versioned GitHub release with all installers is created |
| Manual (`workflow_dispatch`) | Like a push to `main` |

Installers go to releases instead of workflow artifacts because release assets do not count against the artifact
storage quota of the free plan.

Version numbers: the base version comes from `package.json`. Tagged builds use exactly that version (the tag must
match). Nightly and PR builds use `<version>-<run number>` so each build installs over the previous one
(MSI requires a numeric pre-release identifier).

## Cutting a release

1. Move the entries under `## [Unreleased]` in `CHANGELOG.md` to a new version heading.
2. Bump the version in `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `APP_VERSION` in
   `src/core/project.ts` (`npm run version:check` verifies they match).
3. Merge to `main`, then tag: `git tag -a v0.3.0 -m "v0.3.0" && git push origin v0.3.0` (or create the release
   with a new tag in the GitHub UI). The tag also publishes the website, see [website.md](website.md).

## Windows (local)

Prerequisites: Node.js 22 LTS, Rust (rustup, stable, MSVC), Visual Studio 2022 Build Tools with "Desktop development
with C++".

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Output: `src-tauri\target\release\bundle\nsis\*.exe` and `...\msi\*.msi`. The installer embeds the WebView2 offline
installer so machines without internet can install.

Cross-build on Linux (experimental, no MSI):

```bash
sudo apt install mingw-w64 nsis
rustup target add x86_64-pc-windows-gnu
npx tauri build --target x86_64-pc-windows-gnu --bundles nsis \
  --config '{"bundle":{"windows":{"webviewInstallMode":{"type":"downloadBootstrapper"}}}}'
```

## macOS

CI builds a universal `.dmg` (Apple Silicon and Intel, macOS 11+), ad-hoc signed and not notarized. First start: open
the `.dmg`, drag "VanForge 3D" to Applications, start it; macOS blocks it. Then **System Settings → Privacy & Security
→ Open Anyway**. If macOS reports the app as damaged: `xattr -cr "/Applications/VanForge 3D.app"`.

Local build: `rustup target add aarch64-apple-darwin x86_64-apple-darwin` and
`npx tauri build --target universal-apple-darwin --bundles dmg`.

## Browser build

`npm run build:web` writes `dist-web/VanForge3D.html` (the app with code, styles, textures embedded) and
`dist-web/vehicles/` (the vehicle models). Both together work offline by double-click; releases ship them as
`VanForge3D-Browser.zip`.

It also writes `dist-web/standalone/VanForge3D.html`, the same app with the models embedded as inert data blocks. That
one file needs no folder next to it; releases offer it as `VanForge3D.html`. It is right at the per-file limit of the
online copy, so the artifact and the website keep using the split files.

In the split build vehicle models are not inlined: `scripts/vite-vehicle-packs.mjs` turns every `*.glb?url` import into an asset pack
`vehicles/<name>.js`, a script that stores the base64 GLB in a global table. `src/viewport/assetPack.ts` loads a
pack with a `<script>` tag only when the model is shown, because `fetch()` fails from `file://` and in the claude.ai
artifact sandbox. Without the folder the app shows the simplified van and says which file is missing. The build
fails if `VanForge3D.html` exceeds 16 MiB (per-file limit of the online copy) and warns above 12 MiB. The desktop
build keeps binary GLBs. In Chromium browsers saving uses the File System Access API (Ctrl+S writes to the same file); elsewhere
it downloads. Autosave and templates live in the browser's `localStorage`. Inside an iframe (claude.ai artifact) a
custom confirm dialog replaces `window.confirm` and downloads go through the artifact's download capability.

`npm run build:pages` wraps the same files as a website for Cloudflare Pages (`dist-pages/index.html`), see
[website.md](website.md).
