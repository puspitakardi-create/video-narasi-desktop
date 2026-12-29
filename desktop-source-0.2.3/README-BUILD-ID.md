# ANIMACUAN Desktop 0.2.3 — Source Build

Paket ini mengemas UI Video Narasi dari Extension sumber dan Local Engine 0.18.10 ke shell Electron. Ini **belum merupakan installer EXE**. Installer Windows harus dibangun dan diuji di PC Windows.

## Cara membuat installer di Windows

1. Ekstrak seluruh folder paket ke drive `E:`, misalnya `E:\ANIMACUAN-DESKTOP-SOURCE-0.2.3`.
2. Buka PowerShell, masuk ke folder tersebut.
3. Jalankan satu perintah:

```powershell
Set-ExecutionPolicy -Scope Process Bypass -Force
.\BUILD-ANIMACUAN.ps1
```

Skrip otomatis menaruh cache npm/Electron di folder `.build-cache` di samping proyek agar tidak memenuhi drive `C:`. Installer akan dibuat di folder `release`.

## Integrasi pada paket ini

- UI Video Narasi sumber ANIMACUAN.
- Local Engine 0.18.10, termasuk Gemini, TTS satu suara, Soundza, proyek/seri, dan penyimpanan API key Windows DPAPI.
- Shell Electron; UI lokal berjalan pada port 8766 dan Local Engine pada port 8765.
- Adapter kompatibilitas untuk subset `chrome.runtime` dan `chrome.storage` yang dipakai renderer.
- Mediabunny tetap disertakan untuk jalur render MP4.
- Data pengguna diarahkan ke folder userData Electron, bukan folder instalasi.

## Batasan yang belum selesai

- ChatGPT Web fallback belum dipindahkan dari Chrome Extension.
- Pembuatan gambar storyboard melalui Gemini Canvas masih bergantung pada Chrome service worker/content script.
- Preview 10% sebagai tahap workflow tersendiri belum ada di sumber yang diunggah.
- Urutan 13 tahap belum dipisahkan satu per satu; beberapa tahap masih tergabung di UI sumber.
- Render MP4 harus diuji pada PC Windows target. Adanya modul renderer belum membuktikan ekspor berhasil di PC tersebut.

## Persyaratan build

- Windows 10/11 x64.
- Node.js dan npm dibutuhkan untuk membuat installer saja. Aplikasi hasil build membawa runtime Electron.
- Koneksi internet saat build untuk mengambil paket Electron, dan saat memakai layanan Gemini/Soundza.

Jangan salin folder data atau kredensial dari komputer lain. API key disimpan menggunakan Windows DPAPI pada akun Windows yang menjalankan aplikasi.
