# Panduan Instalasi, Google Drive Workspace & Update WA-Gemini di Windows (Tim Customer Service)

Aplikasi **WA-Gemini** tersedia dalam **Installer Windows 1-Klik (`.exe`)** yang sudah membawa **Node.js 22 LTS Portable** dan **System Tray Launcher** sehingga tim Customer Service tidak perlu menginstall Node.js, Git, atau membuka jendela CMD hitam.

---

## Cara 1 (Direkomendasikan): Installer 1-Klik (`WA-Gemini-Setup-x64.exe`)

Cocok untuk seluruh PC/laptop tim Customer Service (Windows 10/11 64-bit, **tanpa hak Administrator**).

1. **Unduh Installer**:
   - Download file **`WA-Gemini-Setup-<versi>-x64.exe`** (atau **`WA-Gemini-Portable-<versi>-win-x64.zip`**) dari halaman GitHub Releases:
     `https://github.com/ark7/wa-gemini/releases`
   - *Alternatif praktis*: kirim file kecil **`installer/windows/WA-Gemini-QuickInstall.cmd`** ke PC CS; saat diklik ganda, script ini otomatis mengunduh dan menjalankan installer `.exe` terbaru.
2. **Jalankan Wizard Instalasi**:
   - Klik ganda `WA-Gemini-Setup-<versi>-x64.exe`.
   - *(Jika muncul layar biru Windows SmartScreen "Windows protected your PC")*: klik **More info** → **Run anyway**.
   - Klik **Install** → **Finish** (terpasang per-user di `%LOCALAPPDATA%\Programs\WA-Gemini`).
3. **Pemakaian Harian via System Tray**:
   - Klik ganda ikon **WA-Gemini** di Desktop.
   - Browser otomatis membuka **`http://localhost:3001`** dan ikon **WA-Gemini** muncul di pojok kanan bawah (**Windows System Tray / Area Notifikasi**).
   - Klik kanan ikon di System Tray untuk:
     - **Buka WA-Gemini (Browser)**
     - **Cek / Jalankan 9Router (AI Gateway)** *(otomatis membantu install & jalankan 9Router bila diperlukan)*
     - **Restart Server WA-Gemini**
     - **Buka Folder Data & Log** (`%LOCALAPPDATA%\WA-Gemini\data`)
     - **Keluar (Matikan WA-Gemini)**
4. **Upgrade Versi Aman (Data Tidak Hilang)**:
   - Seluruh riwayat chat (`wa-gemini.db`), sesi login WhatsApp (`wa-auth/`), dan log tersimpan terpisah di `%LOCALAPPDATA%\WA-Gemini\data`.
   - Menjalankan installer versi baru otomatis menghentikan proses lama, memperbarui aplikasi, dan mempertahankan seluruh data chat & sesi WA Anda.

---

## Cara 2 (Mode Portable ZIP)

Jika tidak memakai `.exe`:
1. Ekstrak `WA-Gemini-Portable-<versi>-win-x64.zip` ke folder mana saja (mis. `D:\WA-Gemini`).
2. Klik ganda **`Buat-Shortcut-Desktop.vbs`** untuk menaruh ikon di Desktop, atau klik ganda **`Launch-WA-Gemini.vbs`** langsung.

---

## Cara 3 (Mode Manual / Developer via CMD)

Jika meng-clone kode sumber GitHub langsung:
1. Install **Node.js 22 LTS** dari https://nodejs.org/ (`node -v`).
2. *(Opsional untuk provider 9Router)*: jalankan `npm install -g 9router` lalu `9router` (atau arahkan Base URL di menu **Pengaturan AI** ke `http://IP-PC-SERVER:20128/v1`).
3. Klik ganda **`install-windows.bat`** (1 kali di awal).
4. Setiap mulai kerja, klik ganda **`start-windows.bat`**.

---

## Setup Google Drive Workspace & Folder Media Sales

Koneksi berjalan langsung via Google Drive API dari menu **`Setup & Update` → `Google Drive Workspace`**:

1. Buat folder di Google Drive Workspace (mis. `WA-Gemini-Workspace`) dan salin **Folder ID** dari URL.
2. Pilih autentikasi:
   - **Service Account JSON (Direkomendasikan untuk Tim CS)**: buat key JSON di Google Cloud Console (Google Drive API aktif), share folder Drive ke `client_email` Service Account sebagai **Content Manager / Editor**, lalu upload file `.json`-nya.
   - **OAuth 2.0 Login**: masukkan `OAuth Client ID` & `Client Secret` (Redirect URI: `http://localhost:3001/api/gdrive/oauth/callback`), lalu hubungkan akun Google Workspace.
3. Klik **"Simpan & Inisialisasi Folder Workspace"** → otomatis membuat subfolder `Knowledge-RAG/`, `Personas-Samples/`, `Backups/`, `Chat-Archives/`, dan `Media-Sales/`.
4. Pilih **Folder Default Media Sales** agar tim CS dapat langsung mengirim gambar, video, PDF, atau dokumen dari panel samping **Media Drive** di Inbox Chat.

---

## Cek & Download Update Aplikasi

- **Untuk pengguna Installer `.exe`**: jalankan installer versi terbaru atau **`WA-Gemini-QuickInstall.cmd`**.
- **Untuk pengguna clone GitHub / mode manual**: buka menu **`Setup & Update` → `Cek Update Repo`** (mendukung PAT untuk repo Private) atau klik ganda **`update-windows.bat`**. Database lokal otomatis di-backup sebelum update diterapkan.
