[CmdletBinding()]
param(
    [string]$InstallDir = 'C:\Program Files\VIDEO NARASI DESKTOP'
)

$ErrorActionPreference = 'Stop'
$SourceRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$SourcePackage = Join-Path $SourceRoot 'package.json'

Write-Host ''
Write-Host 'VIDEO NARASI DESKTOP — PATCH MINIMUM SCRIPT + VISUAL + CAMERA' -ForegroundColor Cyan
Write-Host '=============================================================' -ForegroundColor Cyan

foreach ($name in @('app', 'extension', 'local-engine')) {
    if (-not (Test-Path (Join-Path $SourceRoot $name))) {
        throw "Folder source tidak ditemukan: $name. Jalankan skrip dari folder root proyek."
    }
}
if (-not (Test-Path $SourcePackage)) { throw 'package.json source tidak ditemukan.' }

$exePath = Join-Path $InstallDir 'VIDEO NARASI DESKTOP.exe'
if (-not (Test-Path $exePath)) {
    $manual = Read-Host "Folder instalasi tidak ditemukan. Masukkan folder yang berisi VIDEO NARASI DESKTOP.exe"
    if ([string]::IsNullOrWhiteSpace($manual)) { throw 'Folder instalasi tidak diberikan.' }
    $InstallDir = $manual.Trim('" ')
    $exePath = Join-Path $InstallDir 'VIDEO NARASI DESKTOP.exe'
}
if (-not (Test-Path $exePath)) { throw "Aplikasi tidak ditemukan: $exePath" }

$running = Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -and $_.Path -ieq $exePath
}
if ($running) {
    throw 'Tutup VIDEO NARASI DESKTOP terlebih dahulu, lalu jalankan ulang patch.'
}

$TargetApp = Join-Path $InstallDir 'resources\app'
if (-not (Test-Path $TargetApp)) { throw "Folder aplikasi Electron tidak ditemukan: $TargetApp" }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BackupRoot = Join-Path $SourceRoot "_backup\VND-PATCH-$stamp"
New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
$BackupApp = Join-Path $BackupRoot 'app'
Write-Host "Membuat backup aplikasi: $BackupApp" -ForegroundColor Yellow
Copy-Item $TargetApp $BackupApp -Recurse -Force

try {
    foreach ($name in @('app', 'extension', 'local-engine')) {
        $from = Join-Path $SourceRoot $name
        $to = Join-Path $TargetApp $name
        Write-Host "Memasang $name ..."
        if (Test-Path $to) { Remove-Item $to -Recurse -Force }
        Copy-Item $from $to -Recurse -Force
    }

    Copy-Item $SourcePackage (Join-Path $TargetApp 'package.json') -Force

    foreach ($required in @(
        'app\main.cjs',
        'app\preload.cjs',
        'extension\sidepanel.js',
        'extension\storyboard.js',
        'extension\render-engine.js',
        'local-engine\server.mjs'
    )) {
        if (-not (Test-Path (Join-Path $TargetApp $required))) {
            throw "Verifikasi file gagal: $required"
        }
    }

    Write-Host ''
    Write-Host 'PATCH BERHASIL DIPASANG.' -ForegroundColor Green
    Write-Host "Backup aman: $BackupApp" -ForegroundColor Green
    Write-Host 'Data proyek, Library, API Key, profil suara, dan userData tidak disentuh.' -ForegroundColor Green
}
catch {
    Write-Host "Patch gagal: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Memulihkan aplikasi dari backup...' -ForegroundColor Yellow
    if (Test-Path $TargetApp) { Remove-Item $TargetApp -Recurse -Force }
    Copy-Item $BackupApp $TargetApp -Recurse -Force
    throw 'Patch dibatalkan. Source aplikasi terpasang telah dipulihkan dari backup.'
}
