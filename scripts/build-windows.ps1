# VanForge 3D - reproducible Windows build
# Prerequisites (once):
#   1. Node.js 22 LTS          https://nodejs.org
#   2. Rust (rustup, stable)   https://rustup.rs   (toolchain x86_64-pc-windows-msvc)
#   3. Visual Studio 2022 Build Tools with "Desktop development with C++"
#   4. WebView2 ships with Windows 10/11; the installer embeds the offline installer anyway.
# Run in the project folder:  powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
$ErrorActionPreference = "Stop"
Write-Host "== Install dependencies ==" -ForegroundColor Cyan
npm ci
Write-Host "== Typecheck and tests ==" -ForegroundColor Cyan
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml
Write-Host "== Build installers (NSIS .exe and MSI) ==" -ForegroundColor Cyan
npx tauri build
Write-Host "Done. Installers:" -ForegroundColor Green
Get-ChildItem src-tauri\target\release\bundle\nsis\*.exe, src-tauri\target\release\bundle\msi\*.msi | ForEach-Object { Write-Host "  $($_.FullName)" }
