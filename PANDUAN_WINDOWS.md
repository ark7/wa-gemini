# Panduan Instalasi, Google Drive Workspace & Update WA-Gemini di Windows (Tim Customer Service)

Aplikasi **WA-Gemini** kini tersedia sebagai **Aplikasi Desktop Windows Native (`.exe`)** berbasis Electron dengan **Node.js 22 LTS Portable** dan **Windows System Tray** di dalamnya — sehingga tim Customer Service cukup klik ganda 1 file installer tanpa perlu install Node.js, Git, atau membuka browser/CMD manual.

---

## Cara 1 (Paling Mudah & Direkomendasikan): Aplikasi Desktop `.exe`

Cocok untuk seluruh PC/laptop tim Customer Service (Windows 10/11 64-bit, **tanpa hak Administrator**).

1. **Unduh Installer dari GitHub Releases**:
   - Buka https://github.com/ark7/wa-gemini/releases lalu unduh salah satu:
     - **`WA-Gemini-Setup-<versi>-x64.exe`** — Installer wizard klasik (*Next → Install → Finish*, otomatis buat shortcut Desktop & Start Menu).
     - **`WA-Gemini-Portable-<versi>-x64.exe`** — Aplikasi 1 file portable (tinggal klik ganda langsung terbuka tanpa install).
   - *Alternatif*: jalankan file kecil **`installer/windows/WA-Gemini-QuickInstall.cmd`** agar otomatis mengunduh & menjalankan installer `.exe` terbaru.
2. **Jalankan Instalasi**:
   - Klik ganda `WA-Gemini-Setup-<versi>-x64.exe`.
   - *(Jika muncul layar biru Windows SmartScreen "Windows protected your PC")*: klik **More info** → **Run anyway**.
   - Klik **Next → Install → Finish** (terpasang per-user di `%LOCALAPPDATA%\Programs\WA-Gemini`).
3. **Pemakaian Harian (Aplikasi Desktop + System Tray)**:
   - Buka ikon **WA-Gemini** dari Desktop: jendela aplikasi langsung terbuka dengan fitur **Panduan** kontekstual di sebelah kanan tiap menu.
   - Jika jendela ditutup (`X`), WA-Gemini otomatis mengecil ke **Windows System Tray** (pojok kanan bawah) agar koneksi WhatsApp & Auto-AI tetap aktif di background.
   - Klik kanan ikon di System Tray untuk:
     - **Buka Jendela WA-Gemini**
     - **Buka di Browser (`http://localhost:3001`)**
     - **Restart Server WA-Gemini**
     - **Buka Folder Data & Log** (`%APPDATA%\WA-Gemini\data`)
     - **Keluar (Matikan WA-Gemini)**
4. **Upgrade Versi Aman (Data Tidak Hilang)**:
   - Seluruh database chat (`wa-gemini.db`), sesi login WhatsApp (`wa-auth/`), dan log tersimpan aman di `%APPDATA%\WA-Gemini\data`.
   - Saat install versi baru, seluruh riwayat chat & sesi WhatsApp Anda tetap utuh.

---

## Cara 2 (Mode Manual / Developer via CMD)

Jika menjalankan langsung dari source code GitHub (`git clone`):
1. Install **Node.js 22 LTS** dari https://nodejs.org/ (`node -v`).
2. *(Opsional untuk provider 9Router)*: jalankan `npm install -g 9router` lalu `9router` (atau arahkan Base URL di menu **Pengaturan AI** ke `http://IP-PC-SERVER:20128/v1`).
3. Klik ganda **`install-windows.bat`** (1 kali di awal).
4. Setiap mulai kerja, klik ganda **`start-windows.bat`**.

---

## Setup Google Drive Workspace (Google Sign-In) & Folder Media Sales

Koneksi berjalan langsung via **Google Sign-In (OAuth 2.0 + PKCE)** dari menu **`Setup & Update` → `Google Drive Workspace`**:

1. **Siapkan OAuth Client ID (Sekali Saja)**:
   - Di Google Cloud Console, aktifkan **Google Drive API** dan buat **OAuth Client ID** (tambahkan Authorized Redirect URI `http://localhost:3001/api/gdrive/oauth/callback`), lalu unduh file `client_secret_*.json`.
   - Di menu **`Setup & Update` → `Google Drive Workspace`**, buka bagian *Pengaturan OAuth Client* dan klik **Import `client_secret.json`** (atau isi `OAuth Client ID` manual).
2. **Sign in with Google**:
   - Klik tombol **`Sign in with Google`** lalu pilih akun Google Workspace Anda dan izinkan akses Drive.
3. **Buat atau Pilih Folder Workspace**:
   - Klik **`Buat Otomatis`** untuk membuat folder `WA-Gemini-Workspace` beserta 5 subfolder (`Knowledge-RAG/`, `Personas-Samples/`, `Backups/`, `Chat-Archives/`, dan `Media-Sales/`), atau tempel ID Shared Drive tim lalu klik **Simpan & Inisialisasi Folder Workspace**.
4. **Set Folder Default Media Sales**:
   - Pilih folder media promosi tim Anda agar CS dapat langsung mengirim gambar, video, PDF, atau dokumen dari panel samping **Media Drive** di Inbox Chat.

---

## Cek & Download Update Aplikasi

- **Untuk pengguna Aplikasi Desktop `.exe`**: download & jalankan `WA-Gemini-Setup-<versi-baru>-x64.exe` (atau **`WA-Gemini-QuickInstall.cmd`**).
- **Untuk pengguna clone GitHub / mode manual**: buka menu **`Setup & Update` → `Cek Update Repo`** (mendukung PAT untuk repo Private) atau klik ganda **`update-windows.bat`**. Database lokal otomatis di-backup sebelum update diterapkan.
