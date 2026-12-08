# VanForge 3D – reproduzierbarer Windows-Build
# Voraussetzungen (einmalig):
#   1. Node.js 22 LTS          https://nodejs.org
#   2. Rust (rustup, stable)   https://rustup.rs   (Toolchain x86_64-pc-windows-msvc)
#   3. Visual Studio 2022 Build Tools mit "Desktopentwicklung mit C++"
#   4. WebView2 ist in Windows 10/11 meist vorhanden; der Installer bringt den Offline-Installer mit.
# Aufruf im Projektordner:  powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
$ErrorActionPreference = "Stop"
Write-Host "== Abhängigkeiten installieren ==" -ForegroundColor Cyan
npm ci
Write-Host "== Typprüfung und Tests ==" -ForegroundColor Cyan
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml
Write-Host "== Installer bauen (NSIS .exe und MSI) ==" -ForegroundColor Cyan
npx tauri build
Write-Host "Fertig. Installer liegen unter:" -ForegroundColor Green
Get-ChildItem src-tauri\target\release\bundle\nsis\*.exe, src-tauri\target\release\bundle\msi\*.msi | ForEach-Object { Write-Host "  $($_.FullName)" }
