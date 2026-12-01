# Panduan Instalasi, Google Drive Workspace & Update WA-Gemini di Windows (Tim Customer Service)

Aplikasi **WA-Gemini** dirancang agar mudah dipasang di PC/laptop Windows rekan-rekan Customer Service tanpa perlu setup database eksternal atau compiler C++.

---

## 1. Prasyarat (Cukup Install Sekali)

1. **Install Node.js 22 LTS (atau lebih baru)**
   - Download installer Windows (`.msi` 64-bit) dari: https://nodejs.org/
   - Jalankan installer dan klik **Next** hingga selesai.
   - Verifikasi di Command Prompt (CMD): `node -v` → pastikan `v22.x.x` atau lebih tinggi.

2. **Install & Jalankan 9Router (AI Gateway)**
   - Buka CMD di Windows, jalankan:
     ```bat
     npm install -g 9router
     9router
     ```
   - Buka browser ke `http://localhost:20128` untuk menghubungkan provider AI dan membuat combo (mis. `combostrike`).
   - *(Jika 9Router dijalankan di PC server kantor)*: CS tidak perlu menjalankan `9router` di masing-masing PC — cukup arahkan Base URL di menu **Pengaturan AI** ke `http://IP-PC-SERVER:20128/v1`.

---

## 2. Instalasi & Menjalankan WA-Gemini di Windows

1. Salin atau clone folder `wa-gemini` ke PC Windows (contoh: `C:\wa-gemini`).
2. Klik ganda **`install-windows.bat`** (cukup **1 kali** saat pertama kali setup).
3. Setiap hari saat CS mulai bekerja, klik ganda **`start-windows.bat`** — browser otomatis membuka **`http://localhost:3001`**.

---

## 3. Setup Google Drive Workspace (Penyimpanan & Sinkronisasi Tim CS)

Anda tidak perlu menginstall *Google Drive for Desktop* — koneksi berjalan langsung via Google Drive API dari menu **`Setup & Update` → `Google Drive Workspace`**:

1. **Siapkan Folder Shared Drive / Google Drive**:
   - Buat folder di Google Drive Workspace (mis. `WA-Gemini-Workspace`).
   - Buka folder tersebut di browser dan salin **Folder ID** dari URL (bagian setelah `/folders/...`).
2. **Pilih Metode Autentikasi**:
   - **Cara A — Service Account JSON (Direkomendasikan untuk Tim CS)**:
     1. Buat 1 Service Account di Google Cloud Console (aktifkan **Google Drive API**), buat key JSON, dan simpan file `.json`-nya.
     2. Share folder `WA-Gemini-Workspace` (atau Shared Drive) ke alamat email Service Account (`client_email`) sebagai **Content Manager / Editor**.
     3. Di WA-Gemini menu **`Setup & Update` → `Google Drive Workspace`**, upload file JSON tersebut dan isi **Root Folder ID**.
   - **Cara B — OAuth 2.0 Login**:
     1. Masukkan `OAuth Client ID` & `Client Secret` (pastikan Redirect URI `http://localhost:3001/api/gdrive/oauth/callback` terdaftar di Google Cloud Console).
     2. Klik **Hubungkan dengan Google Workspace** lalu setujui izin Drive.
3. **Inisialisasi & Sinkronisasi**:
   - Klik **"Simpan & Inisialisasi 4 Folder Workspace"** → WA-Gemini otomatis membuat subfolder:
     - `Knowledge-RAG/` (sinkron brosur PDF/TXT/MD antar CS)
     - `Personas-Samples/` (berbagi Persona AI & sample chat anonim)
     - `Backups/` (snapshot SQLite + export Leads CSV)
     - `Chat-Archives/` (arsip chat & ringkasan harian per perangkat CS)
   - Atur **Auto-Sync Berkala** (Manual / 6 Jam / 24 Jam) sesuai kebutuhan.

---

## 4. Cek & Download Update Aplikasi

Jika ada pembaruan kode di repositori GitHub (`https://github.com/ark7/wa-gemini`):
- **Dari Browser (Bisa untuk PC dengan atau tanpa Git)**:
  1. Buka menu **`Setup & Update` → `Cek Update Repo`**.
  2. Jika repo bersifat **Private**, masukkan **GitHub Personal Access Token (PAT)** lalu klik **Simpan**.
  3. Klik **Cek Update Sekarang** untuk melihat changelog commit baru, lalu klik **Download & Terapkan Update**.
  4. Database lokal (`data/wa-gemini.db`) dan `.env` otomatis di-backup dan **tidak akan tertimpa**.
- **Atau lewat Windows Explorer**: klik ganda **`update-windows.bat`**.
