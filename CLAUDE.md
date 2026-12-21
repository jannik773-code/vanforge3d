# CLAUDE.md

VanForge 3D: camper conversion planner for the Toyota Proace City. Tauri 2 (Rust) + React 19 + TypeScript (strict) +
React Three Fiber/drei + zustand + zod. Desktop app and single-file browser build.

## Start here

- Structure and rules: `docs/architecture.md`. Open work: `docs/status.md`. Vehicle facts: `docs/vehicle-data.md`.
- Conventions (branches, commits, PRs, language): `CONTRIBUTING.md`. Releases and CI: `docs/building.md`.
- Owner writes German; reply in German. Repository content is English; the app UI is German by default with an English translation (`tr()`, `src/core/i18n`).

## Commands

```bash
npm ci
npm run typecheck && npm test        # always before committing
npm run e2e -- e2e/<spec>.ts         # Playwright; slow with software rendering, run only affected specs
npm run build:web                    # dist-web/VanForge3D.html + vehicles/ (models loaded separately)
npm run version:check                # versions in package.json, tauri.conf.json, Cargo.toml, project.ts agree
cargo test --manifest-path src-tauri/Cargo.toml
```

In the cloud container Playwright needs `CHROME_PATH` (a Chrome/Chromium binary) with SwiftShader; the dev URL
parameter `?hq` forces full render quality for screenshots.

## Conventions

- Branch `feat/…`, `fix/…`, `refactor/…`, `docs/…`, `chore/…` (or the `claude/…` branch the session assigns).
- Conventional Commits in English: `feat(viewport): …`. One topic per PR, squash merge, delete the branch.
- User-visible change → line under `## [Unreleased]` in `CHANGELOG.md`.
- Logic in `src/core` (no React/DOM imports) with a test in `tests/`. Collision uses only `src/vehicle/geometry.ts`;
  rendering geometry in `src/viewport` never feeds collision.
- Project file schema is version 1: new fields must be optional; otherwise bump the schema and add a migration.
- New comments in English. Translate a file's remaining German comments when you change it anyway.
- Don't commit build output (`dist`, `dist-web`, `browser/`); installers and the browser file go to GitHub Releases.

## Delivery

- Push to `main` publishes the `nightly` pre-release (Windows `.exe`/`.msi`, Mac `.dmg`, standalone `VanForge3D.html`,
  `VanForge3D-Browser.zip`).
- Tag `vX.Y.Z` (matching `package.json`) publishes a stable release with notes from `CHANGELOG.md`.
- Website (Cloudflare, `wrangler.jsonc`) deploys the `release` branch, moved by tags `v*` or the *Publish website* workflow
  (`docs/website.md`). Never commit to `release`.
- The online copy of the browser build is a claude.ai artifact; republish it after user-visible changes on `main`,
  from files (`index.html` = `VanForge3D.html`, plus every `vehicles/*.js`), never as a single document.
