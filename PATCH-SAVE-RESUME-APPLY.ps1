[CmdletBinding()]
param([string]$InstallDir = 'C:\Program Files\VIDEO NARASI DESKTOP')
$ErrorActionPreference = 'Stop'
$SourceRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$SourceExtension = Join-Path $SourceRoot 'extension'
$Files = @('project-manager.js','sidepanel.html','storyboard.js')
Write-Host ''
Write-Host 'VIDEO NARASI DESKTOP — PATCH SIMPAN PROJECT + LANJUTKAN + TOMBOL TERAPKAN' -ForegroundColor Cyan
Write-Host '=======================================================================' -ForegroundColor Cyan
foreach($name in $Files){ if(-not (Test-Path (Join-Path $SourceExtension $name))){ throw "File source tidak ditemukan: extension\$name" } }
$exe = Join-Path $InstallDir 'VIDEO NARASI DESKTOP.exe'
if(-not (Test-Path $exe)){
  $manual = Read-Host 'Masukkan folder instalasi yang berisi VIDEO NARASI DESKTOP.exe'
  if([string]::IsNullOrWhiteSpace($manual)){ throw 'Folder instalasi tidak diberikan.' }
  $InstallDir = $manual.Trim('" ')
  $exe = Join-Path $InstallDir 'VIDEO NARASI DESKTOP.exe'
}
if(-not (Test-Path $exe)){ throw "Aplikasi tidak ditemukan: $exe" }
$running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -ieq $exe }
if($running){ throw 'Tutup VIDEO NARASI DESKTOP terlebih dahulu, lalu jalankan ulang patch.' }
$TargetExtension = Join-Path $InstallDir 'resources\app\extension'
if(-not (Test-Path $TargetExtension)){ throw "Folder extension aplikasi tidak ditemukan: $TargetExtension" }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Backup = Join-Path $SourceRoot "_backup\VND-SAVE-RESUME-$stamp"
New-Item -ItemType Directory -Path $Backup -Force | Out-Null
foreach($name in $Files){ Copy-Item (Join-Path $TargetExtension $name) (Join-Path $Backup $name) -Force }
Write-Host "Backup file lama: $Backup" -ForegroundColor Yellow
try{
  foreach($name in $Files){
    Copy-Item (Join-Path $SourceExtension $name) (Join-Path $TargetExtension $name) -Force
    Write-Host "Memasang extension\$name ..."
  }
  foreach($name in $Files){ if(-not (Test-Path (Join-Path $TargetExtension $name))){ throw "Verifikasi gagal: $name" } }
  Write-Host ''
  Write-Host 'PATCH BERHASIL DIPASANG.' -ForegroundColor Green
  Write-Host "Backup aman: $Backup" -ForegroundColor Green
  Write-Host 'Data project, audio, gambar, Library, API Key, dan userData tidak disentuh.' -ForegroundColor Green
}catch{
  Write-Host "Patch gagal: $($_.Exception.Message)" -ForegroundColor Red
  foreach($name in $Files){ $old=Join-Path $Backup $name; if(Test-Path $old){ Copy-Item $old (Join-Path $TargetExtension $name) -Force } }
  throw 'Patch dibatalkan. File extension lama dipulihkan dari backup.'
}
