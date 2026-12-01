# WA-Gemini — WhatsApp Web AI Sales & Supervisor Workspace

Aplikasi web full-stack untuk menautkan **WhatsApp Web** (via Baileys Multi-Device QR Code), dibekali asisten penjualan AI berbasis **RAG (PDF/TXT/Markdown)**, mode **Auto-Reply** & **Mixing Directive Supervisor**, **Pelabelan Leads CRM**, **Tab Belum Dijawab**, **Dashboard Summary**, **Pelatihan Persona dari Sample Chat Anonim**, **Penyimpanan & Sinkronisasi Google Drive Workspace**, **Cek & Download Update Repositori**, serta dukungan **9Router** dan **BYOK (Google Gemini, OpenAI ChatGPT, Anthropic Claude)**.

## Fitur Utama

- **Tautan WhatsApp Web & Simulator**: Pairing QR Code persisten (`data/wa-auth/`) + Simulator Pesan Customer.
- **9Router & BYOK Multi-Provider LLM**: Gateway lokal **9Router** (`http://localhost:20128/v1`) maupun API key pribadi **Gemini**, **ChatGPT**, atau **Claude**.
- **Auto-Reply & Mixing Directive**: Mode `Auto`, `Hybrid`, atau `Manual` per chat + arahan supervisor untuk menyusun ulang balasan berbasis RAG.
- **RAG Dokumen Penjualan**: Upload brosur/daftar harga/FAQ/script closing (`PDF`, `TXT`, `MD`) dengan hybrid vector + lexical search.
- **Ambil Sample Chat Anonim & Latih Persona**: Sensor otomatis nama asli customer, nomor HP, email, dan rekening sebelum melatih Persona + Sandbox uji coba.
- **Google Drive Workspace Storage & Sync**: Koneksi langsung via Google Drive API (Service Account JSON / OAuth 2.0 + Shared Drives) untuk sinkronisasi `Knowledge-RAG`, `Personas-Samples`, `Backups` (SQLite snapshot + Leads CSV), dan `Chat-Archives`.
- **Setup Wizard & Repo Auto-Updater**: Menu **Setup & Update** berisi checklist kesiapan 5 langkah, cek update commit & changelog dari GitHub, serta download + rebuild aman tanpa menimpa `data/`.

## Cara Menjalankan

### Windows (Direkomendasikan untuk Tim CS)
Lihat panduan lengkap di [PANDUAN_WINDOWS.md](./PANDUAN_WINDOWS.md):
1. Install **Node.js 22 LTS** + jalankan **`9router`** (`npm install -g 9router && 9router`).
2. Klik ganda **`install-windows.bat`** (1 kali saja).
3. Klik ganda **`start-windows.bat`** → buka `http://localhost:3001`.
4. Untuk update aplikasi kapan saja: buka menu **Setup & Update → Cek Update Repo** atau klik ganda **`update-windows.bat`**.

### Linux / macOS
```bash
npm install && npm --prefix server install && npm --prefix client install
npm run build
npm start
```
