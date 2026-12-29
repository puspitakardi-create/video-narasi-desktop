$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectRoot

Write-Host ''
Write-Host '==========================================' -ForegroundColor DarkYellow
Write-Host '       BUILD ANIMACUAN DESKTOP' -ForegroundColor Yellow
Write-Host '==========================================' -ForegroundColor DarkYellow
Write-Host "Folder kerja: $ProjectRoot"
Write-Host ''

$Node = Get-Command node.exe -ErrorAction SilentlyContinue
$Npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js belum terpasang. Pasang Node.js x64, lalu jalankan skrip ini kembali.' }
if (-not $Npm) { throw 'npm.cmd tidak ditemukan. Periksa instalasi Node.js.' }

# Installer Electron membutuhkan ruang yang cukup. Simpan cache di drive proyek,
# bukan di C:, karena drive sistem pada komputer target terbatas.
$ProjectDrive = [System.IO.Path]::GetPathRoot($ProjectRoot)
$DriveLetter = $ProjectDrive.TrimEnd('\\')
$Drive = Get-PSDrive -Name $DriveLetter.TrimEnd(':') -ErrorAction SilentlyContinue
if ($Drive -and $Drive.Free -lt 3GB) {
  throw "Ruang kosong di $DriveLetter kurang dari 3 GB. Kosongkan ruang atau pindahkan folder ANIMACUAN ke drive lain."
}
if ($ProjectRoot -match '^[Cc]:\\') {
  Write-Warning 'Folder proyek berada di drive C:. Untuk menghindari memenuhi drive sistem, ekstrak proyek ke E: lalu jalankan build dari sana.'
}

$CacheRoot = Join-Path $ProjectRoot '.build-cache'
$env:npm_config_cache = Join-Path $CacheRoot 'npm'
$env:ELECTRON_CACHE = Join-Path $CacheRoot 'electron'
$env:ELECTRON_BUILDER_CACHE = Join-Path $CacheRoot 'electron-builder'
New-Item -ItemType Directory -Force -Path $CacheRoot | Out-Null

Write-Host '[1/5] Memeriksa file inti dan modul Local Engine...' -ForegroundColor Cyan
$Required = @(
  'package.json','app\\main.cjs','app\\preload.cjs',
  'extension\\sidepanel.html','extension\\desktop-shim.js',
  'extension\\sidepanel.js','extension\\render-engine.js',
  'local-engine\\server.mjs','local-engine\\series-store.mjs',
  'local-engine\\smart-cache.mjs','local-engine\\tts-engine.mjs'
)
foreach ($File in $Required) {
  if (-not (Test-Path (Join-Path $ProjectRoot $File) -PathType Leaf)) {
    throw "File penting tidak ditemukan: $File"
  }
}

Write-Host '[2/5] Memvalidasi sintaks JavaScript...' -ForegroundColor Cyan
$CodeFiles = Get-ChildItem -Path (Join-Path $ProjectRoot 'app'),(Join-Path $ProjectRoot 'extension'),(Join-Path $ProjectRoot 'local-engine') -Recurse -File | Where-Object { $_.Extension -in @('.js','.cjs','.mjs') }
foreach ($File in $CodeFiles) {
  & $Node.Source --check $File.FullName
  if ($LASTEXITCODE -ne 0) { throw "Pemeriksaan sintaks gagal: $($File.FullName)" }
}
Write-Host "   $($CodeFiles.Count) file JavaScript lolos pemeriksaan sintaks." -ForegroundColor Green

Write-Host '[3/5] Memasang komponen build...' -ForegroundColor Cyan
& $Npm.Source install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'npm install gagal. Periksa koneksi internet dan ruang kosong pada drive proyek.' }

Write-Host '[4/5] Membuat installer Windows...' -ForegroundColor Cyan
& $Npm.Source run dist:win
if ($LASTEXITCODE -ne 0) { throw 'Pembuatan installer gagal. Periksa pesan error di atas.' }

$ReleaseDir = Join-Path $ProjectRoot 'release'
$Installer = Get-ChildItem $ReleaseDir -Filter 'ANIMACUAN-Setup-*.exe' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $Installer) { throw 'Build selesai tetapi ANIMACUAN-Setup-*.exe tidak ditemukan di folder release.' }

Write-Host '[5/5] Installer berhasil dibuat:' -ForegroundColor Green
Write-Host $Installer.FullName -ForegroundColor Green
Write-Host 'Catatan: installer perlu diuji di Windows sebelum dinyatakan siap digunakan.' -ForegroundColor Yellow
Start-Process explorer.exe $ReleaseDir
