# Panduan Instalasi, Google Drive Workspace & Update WA-Gemini di Windows (Tim Customer Service)

Aplikasi **WA-Gemini** kini tersedia sebagai **Aplikasi Desktop Windows Native (`.exe`)** berbasis Electron dengan **Node.js 22 LTS Portable** dan **Windows System Tray** di dalamnya — sehingga tim Customer Service cukup klik ganda 1 file installer tanpa perlu install Node.js, Git, atau membuka browser/CMD manual.

---

## Cara 1 (Paling Mudah & Direkomendasikan): Aplikasi Desktop `.exe`

Cocok untuk seluruh PC/laptop tim Customer Service (Windows 10/11 64-bit, **tanpa hak Administrator**).

1. **Unduh Installer dari GitHub Releases**:
   - Buka https://github.com/ark7/wa-gemini/releases lalu unduh salah satu:
     - **`WA-Gemini-Setup-<versi>-x64.exe`** — Installer wizard klasik (*Next → Install → Finish*, otomatis buat shortcut Desktop & Start Menu, paling smooth untuk pemakaian harian).
     - **`WA-Gemini-Portable-Folder-<versi>-win-x64.zip`** — **Portable Folder (Ekstrak 1×, Paling Smooth Tanpa Install)**: ekstrak sekali ke folder/flashdisk lalu klik ganda `WA-Gemini.exe` (launch instan 1–2 detik, tanpa ekstraksi ulang ke `%TEMP%`).
     - **`WA-Gemini-Portable-<versi>-x64.exe`** — Aplikasi 1 file portable praktis (dilengkapi splash screen instan & bundle super ringkas).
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
     - **Ganti URL / Port Server...** *(bila ingin memindahkan port lokal atau menyambungkan ke server LAN kantor)*
     - **Restart Server WA-Gemini**
     - **Buka Folder Data & Log** (`%APPDATA%\WA-Gemini\data`)
     - **Keluar (Matikan WA-Gemini)**
4. **Penanganan Bentrok Port Otomatis saat Startup (Form Intervensi URL / Port)**:
   - Jika port default `3001` sedang dipakai aplikasi lain saat startup atau Anda ingin langsung terhubung ke PC server kantor, layar splash menampilkan **rekomendasi port kosong** serta **Form Intervensi URL / Port** untuk mencoba port baru atau mengganti URL secara visual tanpa CMD.
5. **Upgrade Versi Aman (Data Tidak Hilang)**:
   - Seluruh database chat (`wa-gemini.db`), sesi login WhatsApp (`wa-auth/`), dan log tersimpan aman di `%APPDATA%\WA-Gemini\data`.
   - Saat install versi baru, seluruh riwayat chat & sesi WhatsApp Anda tetap utuh.

---

## Ringkasan Fitur & Panduan Interaktif (v1.3.7)

- **Global AI Answer (Bantu Jawab Otomatis + Jeda Saat Supervisor Aktif)**: saklar global **AI Answer** di bagian atas halaman **Inbox** dengan durasi tunggu pilihan (`30 dtk`–`5 mnt` / kustom); saat **NONAKTIF** 100% balasan dihandle supervisor, dan saat **AKTIF** AI otomatis membantu menjawab sesuai Knowledge Base bila supervisor belum sempat merespon, serta otomatis **dijeda sementara** begitu supervisor mulai mengetik/merespon agar tidak terjadi balasan ganda.
- **Alarm & Warning SLA Pesan Belum Tertangani (Preset)**: kirim peringatan bertahap (**INFO / WARNING / ALARM KRITIS**) ke nomor WhatsApp supervisor/manager tertentu saat pesan customer melewati batas menit tunggu, lengkap dengan 3 preset bawaan, preset kustom, guardrails jam operasional, tombol **Tes Kirim WA**, dan riwayat log alarm di halaman **Pengaturan**.
- **2-Way Reply Bubble, Keterangan Tanggal Chat, Video Cepat, Tab Panduan Pojok Bawah & Stabilitas Koneksi WA**: tombol hover **Balas** (quote native WhatsApp 2-arah + klik quote untuk lompat ke pesan asli), pemisah tanggal (`Hari Ini` / `Kemarin` / tanggal lengkap) + tooltip waktu di tiap pesan, disk-streaming upload + Baileys `mediaCache` + lazy video player agar kirim video tetap kencang, tab vertikal tipis `PANDUAN` di pojok kanan bawah tanpa menutupi panel, serta hardening kestabilan sesi WhatsApp agar tidak mudah terputus mendadak.
- **Sinkronisasi Pesan Per-Halaman & Chunked (Prioritas Halaman Terbaru)**: saat WhatsApp terhubung, **Halaman 1 (25 chat terbaru)** langsung tersedia & bisa dipakai CS seketika, sementara halaman arsip lama disinkronkan bertahap di background dengan progress bar per halaman tanpa membuat UI lag.
- **Sheet Viewer Grid Spreadsheet Biasa**: tampilan pratinjau Google Sheets / Excel kini memakai kolom standar **`A, B, C, ...`** & nomor baris **`1, 2, 3, ...`** (tanpa memotong Baris 1 menjadi header kolom), mendukung merged cells, baris pemisah, Note di baris mana pun, dan salin baris bersih ke chat.
- **Portable & Installer Super Ringkas & Smooth**: backend dikemas menjadi 1 file tunggal (`esbuild`) dan berjalan di atas Node.js 22 bawaan Electron (memangkas ~5.900 file lepas & ratusan MB beban ekstraksi), dilengkapi splash screen instan saat buka Portable `.exe`, opsi **Portable Folder `.zip`** tanpa ekstraksi ulang, serta proteksi anti-crash untuk error retry WhatsApp/Baileys transien.
- **Edit & Hapus Pesan 2-Arah WhatsApp**: arahkan kursor ke gelembung chat untuk **Edit inline** pesan teks keluar (batas 15 menit WhatsApp, tampil label `(diedit)`) atau **Hapus pesan** (*Hapus untuk Semua Orang* di WhatsApp maupun *Hapus di WA-Gemini Saja*), plus sinkronisasi 2-arah bila diedit/dihapus dari WhatsApp Web atau HP.
- **Informasi Versi & Deteksi Update Otomatis**: nomor versi tampil jelas di Sidebar, judul window, System Tray, dan jendela splash startup; dilengkapi auto-check update di background, tombol `Cek` 1-klik, dan banner notifikasi saat rilis baru tersedia.
- **Google Sheets Tanpa Upload, Copy Notes & Video Testimoni hingga 50 MB**: tempel langsung link Google Sheets/Docs di Viewer (tanpa upload), baca & salin isi sel panjang serta **Catatan / Note sel** Google Sheets, drag & drop video 1x jalan dengan progress bar upload, video hingga **50 MB** (`.mp4`/`.mov`) tetap terkirim sebagai video native, kolom balas bebas pesan error AI, dan balasan dari WhatsApp Web otomatis tampil di WA-Gemini.
- **Drag & Drop Multi-Media & Auto-Preview `Doc Viewer` / `Sheet Viewer` (2 Tab)**: seret satu atau banyak file format apapun (gambar, GIF, video `.mp4/.mov/.webm/.mkv`, audio, PDF, DOCX, XLSX, ODS, ZIP) dari Sidebar Lokal, Google Drive, atau File Explorer langsung ke dialog chat; klik file dokumen/spreadsheet untuk langsung melihat & menyalin isinya di stack `Doc Viewer` & `Sheet Viewer` (termasuk toggle **Preview PDF** visual).
- **Pemutar Video Lengkap, Media Chat Normal & Emoji/Meme Picker**: gambar/stiker, video (inline + tombol **Perbesar** Video Lightbox), audio/voice note, dan dokumen tampil utuh di dialog chat; tombol **`😊`** di samping `📎` menyediakan **Emoji / Icon** (insert ke kursor) serta **Meme & Stiker** (bawaan CS + unggah meme kustom).
- **Sync Nama List User vs Dialog Anonim**: klik **Sync Nama** untuk menarik nama kontak WhatsApp ke daftar user kiri, sementara gelembung percakapan di tengah tetap anonim dengan label **Customer** dan **Customer Service**.
- **Panduan Interaktif di Tiap Menu & Fitur**: klik tombol **Panduan** di header menu atau di sudut panel fitur (Inbox, Leads, Knowledge RAG, Kontak, Tautkan WhatsApp, Pengaturan AI, Persona, Dashboard) untuk langsung membuka contoh kasus nyata, atau gunakan kotak pencarian di dalam panel Panduan.
- **Inbox Terstruktur CS**: tab utama dipisah antara **Belum Direspon** (urut SLA tunggu terlama) dan **Sudah Direspon**, lengkap dengan filter **multi-label + Tanpa Label**, pencarian **nama / nomor `08...` / label**, dan pengurutan prioritas.
- **Nama Customer & Format `+62` Indonesia**: nomor WhatsApp dinormalisasi otomatis ke format `+62`, terhubung dengan peta `@lid`, dan tersedia tombol **Sync / Sync Nama dari WA**.
- **Label Kustom & Sinkronisasi 2-Arah WA Business**: buat & warnai label kustom (mis. `hot lead`) dengan refleksi 2-arah ke akun WhatsApp Business.
- **Pengayaan Knowledge Base RAG**: selain upload PDF/TXT/MD, tersedia panel **Tarik Sumber Data Eksternal** untuk menarik halaman **URL**, **API Endpoint** (Bearer, API Key, Basic, Query Params, Custom Header, JSON Path), dan **Webhook Push**.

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
