# Panduan Instalasi & Pemakaian WA-Gemini di Windows (Untuk Tim Customer Service)

Aplikasi **WA-Gemini** dirancang agar mudah dipasang di PC/laptop Windows rekan-rekan Customer Service tanpa perlu setup database eksternal atau compiler C++.

---

## 1. Prasyarat (Cukup Install Sekali)

1. **Install Node.js 22 LTS (atau lebih baru)**
   - Download installer Windows (`.msi` 64-bit) dari: https://nodejs.org/
   - Jalankan installer dan klik **Next** hingga selesai.
   - Verifikasi di Command Prompt (CMD):
     ```bat
     node -v
     ```
     Pastikan muncul `v22.x.x` atau lebih tinggi.

2. **Install & Jalankan 9Router (AI Gateway)**
   - Buka CMD di Windows, jalankan:
     ```bat
     npm install -g 9router
     9router
     ```
   - Buka browser ke `http://localhost:20128` untuk login/menghubungkan provider AI serta menyiapkan model atau combo (misalnya `combostrike`).
   - Biarkan jendela CMD `9router` tetap terbuka selama jam kerja CS.
   - *(Opsional)* Jika 9Router dijalankan di PC server terpisah di jaringan kantor, CS tidak perlu menjalankan `9router` di masing-masing PC — cukup arahkan Base URL di menu **Pengaturan AI** ke `http://IP-PC-SERVER:20128/v1`.

---

## 2. Instalasi WA-Gemini di Windows (1 Klik)

1. Salin folder `wa-gemini` ke PC Windows (contoh: `C:\wa-gemini`).
2. Klik ganda file **`install-windows.bat`** di dalam folder `C:\wa-gemini`.
   - Script ini akan otomatis menginstall dependensi (`npm install`) dan membuild server serta tampilan web (`npm run build`).
   - Tunggu hingga muncul pesan **`INSTALASI BERHASIL!`**.

---

## 3. Menjalankan Aplikasi Setiap Hari

1. Pastikan `9router` sudah berjalan (jika menggunakan 9Router).
2. Klik ganda **`start-windows.bat`**.
3. Browser akan otomatis terbuka ke **`http://localhost:3001`**.
   - Jika muncul popup *Windows Defender Firewall* untuk `node.exe`, centang **Private networks** lalu klik **Allow access**.
   - Jangan tutup jendela CMD `start-windows.bat` selama aplikasi digunakan.

---

## 4. Langkah Setup Awal di Browser

Di dalam aplikasi `http://localhost:3001`, Anda juga bisa membuka menu **`Panduan Setup`** di sidebar kiri kapan saja untuk melihat checklist interaktif:

1. **Pengaturan AI**:
   - Pilih **9Router (Local Gateway)**, pastikan Base URL (`http://localhost:20128/v1`), klik **Muat Daftar Model** untuk memilih model/combo, klik **Simpan Pengaturan**, lalu klik **Test Koneksi**.
   - *(Alternatif)* Jika ingin memakai API key langsung, pilih **Google Gemini**, **OpenAI ChatGPT**, atau **Anthropic Claude** dan masukkan API key masing-masing.
2. **Knowledge RAG**:
   - Upload brosur produk, daftar harga, promo, atau script closing (format **PDF**, **TXT**, atau **Markdown**) agar AI menjawab akurat sesuai data toko.
3. **Tautkan WhatsApp**:
   - Klik **Tampilkan QR Code**, lalu scan dari HP WhatsApp tim CS (*Perangkat Tertaut → Tautkan Perangkat*).
   - Tersedia juga **Simulator Pesan Customer** untuk latihan CS sebelum menautkan nomor WhatsApp asli.
4. **Latih Persona (Opsional)**:
   - Ambil potongan chat terbaik dari Inbox (**Ambil Sample Latih**) — nama asli customer otomatis disensor menjadi `[NAMA_CUSTOMER]` — lalu latih menjadi Persona agent.

---

## 5. Tips Operasional Aman untuk Tim CS

- Prioritaskan tab **`Belum Dijawab`** dan **`Perlu Arahan`** di menu **Inbox Chat**.
- Gunakan mode **`Hybrid`** agar AI menyiapkan draft + sitasi brosur, lalu CS/Supervisor tinggal memberi arahan di kolom **Mixing Directive** (*"kasih promo hari ini"*) atau langsung klik **Kirim**.
- Tombol **`Master AI: PAUSE`** di pojok kiri bawah dapat mematikan seluruh balasan otomatis secara instan kapan saja.
