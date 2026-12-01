# WA-Gemini — WhatsApp Web AI Sales & Supervisor Workspace

Aplikasi web full-stack untuk menautkan **WhatsApp Web** (via Baileys Multi-Device QR Code), dibekali asisten penjualan AI berbasis **RAG (PDF/TXT/Markdown)**, mode **Auto-Reply** & **Mixing Directive Supervisor**, **Pelabelan Leads CRM**, **Tab Belum Dijawab**, **Dashboard Summary**, **Pelatihan Persona dari Sample Chat Anonim**, serta dukungan **9Router** dan **BYOK (Google Gemini, OpenAI ChatGPT, Anthropic Claude)**.

## Fitur Utama

- **Tautan WhatsApp Web & Simulator**: Pairing QR Code persisten (`data/wa-auth/`) + Simulator Pesan Customer untuk pengujian cepat.
- **9Router & BYOK Multi-Provider LLM**: Terhubung ke gateway lokal **9Router** (`http://localhost:20128/v1`) maupun API key pribadi **Gemini**, **ChatGPT**, atau **Claude**.
- **Auto-Reply & Mixing Directive**: Pilih mode `Auto`, `Hybrid`, atau `Manual` per percakapan; supervisor bisa memberi arahan singkat agar AI menyusun ulang balasan sesuai konteks + data RAG.
- **RAG Dokumen Penjualan**: Upload brosur/daftar harga/FAQ/script closing (`PDF`, `TXT`, `MD`) dengan hybrid vector + lexical search.
- **Ambil Sample Chat Anonim & Latih Persona**: Sensor otomatis nama asli customer, nomor HP, email, dan rekening sebelum melatih dan menyimpan berbagai Persona agent + Sandbox uji coba.
- **Dashboard Summary, Pelabelan Leads & Tab Belum Dijawab**: Funnel leads, custom tags, antrean prioritas belum dijawab, dan export CSV.
- **Panduan Setup di Dalam Aplikasi**: Menu **Panduan Setup** berisi checklist kesiapan live dan langkah instalasi Windows untuk tim CS.

## Cara Menjalankan

### Windows (Direkomendasikan untuk Tim CS)
Lihat panduan lengkap di [PANDUAN_WINDOWS.md](./PANDUAN_WINDOWS.md):
1. Install **Node.js 22 LTS** + jalankan **`9router`** (`npm install -g 9router && 9router`).
2. Klik ganda **`install-windows.bat`** (1 kali saja).
3. Klik ganda **`start-windows.bat`** → buka `http://localhost:3001`.

### Linux / macOS (Development)
```bash
npm install && npm --prefix server install && npm --prefix client install
npm run dev
```
Atau mode produksi:
```bash
npm run build
npm start
```
