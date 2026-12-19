# VanForge 3D

Millimetre-accurate camper conversion planner for the **Toyota Proace City** (HSN 5013 / TSN AOM).
Desktop app (Tauri 2 + React + Three.js) that runs fully offline, plus a single-file browser build.
The user interface is in German.

![Example project](docs/images/drawers-open.png)

## Download

| Platform | Where |
|---|---|
| Windows | [Releases](https://github.com/jannik773-code/vanforge3d/releases): `*_Update.exe` (small) or `*_Vollversion.exe` (offline, bundles WebView2) or `.msi` |
| macOS | [Releases](https://github.com/jannik773-code/vanforge3d/releases): universal `.dmg` (Apple Silicon + Intel, unsigned, see [docs/building.md](docs/building.md#macos)) |
| Browser | `VanForge3D-Browser.zip` from the same release: unpack it and open `VanForge3D.html` by double-click in Chrome, Edge or Opera GX (keep the `vehicles` folder next to it). Online copy: [claude.ai artifact](https://claude.ai/artifact/M34FZjXJcAABagSSQhbShh) |

Tagged releases (`v0.2.0`, …) are stable. The `nightly` pre-release is rebuilt on every push to `main`.

## Features

- Vehicle model from a data file in which every dimension carries an evidence status
  (CONFIRMED / MEASURED / DERIVED / ESTIMATED / UNKNOWN), measurement assistant, L1/L2
- Build layers (insulation, lining, floor on battens), realistic cargo interior and photoreal exterior
- Panels with free outlines and cut-outs, parametric cabinets, drawer editor, fasteners
- Collision check (SAT with exact penetration depth) including motion check along drawer travel
- Day/night layouts with conversion animation, twelve build presets (six of them maximise storage and plan the dog's place by day and night)
- Planning: weight and axle loads, power planner, cut list (PDF/CSV/SVG/DXF), registration check, build instructions PDF
- Undo/redo, atomic save with backup, autosave and recovery, BOM, GLB export, share link

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version and [docs/status.md](docs/status.md) for open work.

## Development

```bash
npm ci
npm run dev          # browser preview at http://localhost:1420
npm run tauri:dev    # desktop window
npm run typecheck
npm test             # unit tests (Vitest)
npm run e2e          # end-to-end tests (Playwright, needs Chrome; set CHROME_PATH if needed)
npm run build:web    # browser build -> dist-web/VanForge3D.html + dist-web/vehicles/
npm run build:pages  # website for Cloudflare Pages -> dist-pages/ (docs/website.md)
cargo test --manifest-path src-tauri/Cargo.toml
```

More: [architecture](docs/architecture.md) · [building and releasing](docs/building.md) ·
[vehicle data](docs/vehicle-data.md) · [contributing](CONTRIBUTING.md)

## License

VanForge is freeware: free to use, all rights reserved (see [LICENSE](LICENSE)). Results you create belong to you.
Open-source components keep their own licenses; the app lists them under *Rechtliches → Lizenzen*. Legal notice,
privacy policy and terms live in the app as well, see [docs/legal.md](docs/legal.md).

## Disclaimer

VanForge does not replace structural calculations, a technical inspection, or a professional electrical or gas
installation.
