# Website (Cloudflare Pages)

The browser build is published as a website on [Cloudflare Pages](https://pages.cloudflare.com/) (free plan:
unlimited static requests, 500 builds per month, 25 MiB per file). The GitHub repository stays private; Cloudflare
reads it through its GitHub app.

## Branches

| Branch | Role |
|---|---|
| `main` | Development. Every merge updates the `nightly` pre-release, **not** the website. |
| `release` | What the website shows. Cloudflare builds and deploys every push to it. Never commit to it directly. |

`release` is moved only by the **Publish website** workflow (`.github/workflows/publish-web.yml`):

- **Stable release:** pushing a tag `v*` (see [building.md](building.md#cutting-a-release)) moves `release` to the
  tag. The website then shows exactly the version of the GitHub release.
- **Manual:** Actions → *Publish website* → *Run workflow*, field *ref*: a tag (`v0.3.0`), a branch (`main`, e.g. for
  a hotfix) or a commit. Empty = newest `v*` tag. An older tag rolls the website back.

Before moving `release` the workflow runs the same build as Cloudflare, so a broken build never reaches the branch.
Tags older than this setup (`v0.2.0`) have no `build:pages` script and can't be published.

## Build

`npm run build:pages` runs the browser build and assembles `dist-pages/`:

| File | Source |
|---|---|
| `index.html` | `dist-web/VanForge3D.html` (single file, everything embedded) |
| `_headers` | `deploy/cloudflare/_headers`: security headers, `index.html` revalidated on every visit |
| `robots.txt` | `deploy/cloudflare/robots.txt` |

The script fails if a file exceeds 25 MiB and warns above 20 MiB; CI runs it on every pull request. The detailed
vehicle model makes `index.html` about 16 MiB, so more vehicles must be loaded as separate files (not inlined)
before the limit is reached.

Node version: `.node-version` (22), read by Cloudflare's build image and matching CI.

## Cloudflare project settings

| Setting | Value |
|---|---|
| Framework preset | None |
| Production branch | `release` |
| Build command | `npm run build:pages` |
| Build output directory | `dist-pages` |
| Root directory | (empty) |
| Preview deployments | None (saves builds; `main` is tested in CI and in the `nightly` release) |

The site is reachable at `https://<project-name>.pages.dev`; a custom domain can be added later under
*Custom domains* without changing the repository.

## Before the site is announced publicly

Not part of the code, owner's tasks: license decision, Impressum, privacy policy, labels for affiliate links,
check the rights of all 3D models, textures and libraries, liability note for calculations.
