import type { NavTab } from '../components/Sidebar';

export interface GuideUseCase {
  title: string;
  situation: string;
  steps: string[];
  result: string;
}

export interface MenuGuide {
  tab: NavTab;
  title: string;
  subtitle: string;
  summary: string;
  quickSteps: string[];
  useCases: GuideUseCase[];
  tips: string[];
}

export const USER_GUIDES: Record<NavTab, MenuGuide> = {
  dashboard: {
    tab: 'dashboard',
    title: 'Panduan Dashboard Supervisor',
    subtitle: 'Pantau antrean chat, SLA respon & funnel leads',
    summary:
      'Halaman ringkasan pagi untuk memastikan tidak ada pesan pelanggan yang terlewat, melihat status WhatsApp, dan memantau konversi penjualan.',
    quickSteps: [
      'Cek kartu KPI "Belum Dijawab" dan "Perlu Arahan" di bagian atas.',
      'Klik chat prioritas di daftar antrean untuk langsung membuka Inbox Chat.',
      'Pantau grafik funnel Leads (New → Hot → Won) untuk target follow-up tim.',
      'Cek status koneksi WhatsApp & Master AI di pojok kiri bawah.',
    ],
    useCases: [
      {
        title: 'Briefing Pagi Supervisor (Cek Chat Menggantung)',
        situation:
          'Pagi hari baru buka aplikasi, ada 6 chat masuk semalam yang belum sempat dibalas.',
        steps: [
          'Lihat angka "Belum Dijawab" pada kartu KPI paling kiri.',
          'Klik nama pelanggan dengan waktu tunggu paling lama di daftar prioritas.',
          'Anda langsung masuk ke Inbox Chat pelanggan tersebut tanpa perlu cari manual.',
        ],
        result:
          'Seluruh chat semalam tertangani terurut dari yang paling mendesak dalam hitungan menit.',
      },
      {
        title: 'Mengatasi Lonjakan Chat dengan Aman',
        situation:
          'Promo baru rilis sehingga chat masuk bersamaan dan tim CS kewalahan membalas.',
        steps: [
          'Pastikan kartu status Master AI dalam kondisi AKTIF dan koneksi WhatsApp hijau.',
          'Cek panel "Perlu Arahan" untuk chat komplain/nego khusus yang di-eskalasi AI.',
          'Tangani chat yang butuh keputusan manusia saja, biarkan AI menangani tanya harga standar.',
        ],
        result:
          'Tim CS fokus ke calon pembeli serius dan komplain, sementara pertanyaan berulang dijawab cepat oleh AI.',
      },
    ],
    tips: [
      'Jika ada keadaan darurat (misalnya kesalahan info promo di brosur), klik tombol Master AI: PAUSE di sidebar kiri bawah untuk menghentikan semua auto-reply seketika.',
    ],
  },

  inbox: {
    tab: 'inbox',
    title: 'Panduan Inbox Chat & Co-Pilot',
    subtitle: 'Balas chat, Mixing Directive AI, Lampiran Lokal/Drive & Simpan Kontak',
    summary:
      'Pusat kerja utama tim CS & Supervisor. Anda bisa mengirim balasan manual, menyuruh AI menyusun draft dengan arahan singkat, melampirkan gambar/PDF dari Perangkat Lokal (dengan memori folder terakhir otomatis) atau Google Drive, serta menyimpan kontak baru.',
    quickSteps: [
      'Pilih tab antrean di kiri ("Belum Dijawab" atau "Perlu Arahan") lalu klik chat.',
      'Pilih mode di header chat: Auto (AI balas otomatis), Hybrid (AI buatkan draft), atau Manual.',
      'Gunakan kolom Mixing Directive di bawah chat untuk memberi instruksi cepat ke AI sebelum kirim.',
      'Klik ikon klip kertas (📎) di sebelah kotak pesan atau tombol "Lampiran" di kanan atas untuk kirim file dari Perangkat Lokal maupun Google Drive.',
    ],
    useCases: [
      {
        title: 'Kirim Brosur / Foto dari Perangkat Lokal (Folder Terakhir Otomatis)',
        situation:
          'Pelanggan bertanya "Boleh kirim katalog harga dan foto produk yang warna hitam kak?".',
        steps: [
          'Klik ikon klip kertas (📎) di sebelah kotak chat untuk membuka tab "Lampiran → Perangkat Lokal".',
          'Pilih folder penyimpanan di PC (mis. Documents/Brosur) atau klik "Pilih via File Explorer" / drag-and-drop file ke panel.',
          'Saat nanti membuka panel Lampiran lagi untuk pelanggan lain, WA-Gemini otomatis membuka kembali folder terakhir yang Anda gunakan.',
          'Klik file gambar/PDF yang ingin dikirim, isi caption singkat, lalu klik "Kirim ke Pelanggan".',
        ],
        result:
          'Gambar/PDF terkirim ke WhatsApp lengkap dengan preview di gelembung chat tanpa perlu mencari ulang foldernya.',
      },
      {
        title: 'Mixing Directive: Nego Harga & Diskon Khusus',
        situation:
          'Pelanggan minta potongan ongkir atau diskon beli 3 paket, sehingga AI mengeskalasi ke "Perlu Arahan".',
        steps: [
          'Ketik arahan singkat di kolom Mixing Directive, misalnya: "Kasih gratis ongkir jabodetabek kalau checkout hari ini".',
          'Klik "Susun dengan AI". AI otomatis menulis balasan sopan mengikuti fakta Knowledge Base + arahan Anda.',
          'Periksa draft hasilnya, edit bila perlu, lalu klik "Kirim".',
        ],
        result:
          'CS tidak perlu mengetik panjang dari nol, namun keputusan diskon tetap 100% di tangan supervisor.',
      },
      {
        title: 'Simpan Kontak Pelanggan Baru Langsung ke WhatsApp',
        situation:
          'Ada prospek potensial masuk masih berupa nomor (+62812...) dan perlu disimpan agar tercatat di HP CS.',
        steps: [
          'Klik tombol "Simpan Kontak WA" tepat di samping nomor HP pada header chat.',
          'Isi Nama Kontak, Perusahaan (opsional), dan Catatan lalu klik "Simpan & Sync ke WhatsApp".',
        ],
        result:
          'Kontak tersimpan ke buku alamat WhatsApp dan tetap terisolasi agar nama/nomor tidak masuk ke learning AI.',
      },
    ],
    tips: [
      'Saat CS membalas manual di HP atau di panel ini pada chat bermode Auto, sistem otomatis menjeda mode chat menjadi Hybrid (jika Auto-Pause aktif) agar AI tidak menimpa percakapan Anda.',
    ],
  },

  trainer: {
    tab: 'trainer',
    title: 'Panduan Latih Persona AI',
    subtitle: 'Tiru gaya bahasa CS terbaik secara anonim & aman',
    summary:
      'Ajari AI meniru gaya sapaan, empati, dan pola closing CS terbaik Anda menggunakan transkrip chat yang sudah disensor (anonim).',
    quickSteps: [
      'Ambil sample chat bagus dari tombol "Ambil Sample Latih" di Inbox Chat atau paste chat manual.',
      'Periksa hasil sensor otomatis (nama, nomor HP, email, rekening, dan kontak WA disensor).',
      'Pilih Persona (atau buat baru), centang sample terbaik, lalu klik "Latih Persona".',
      'Uji hasil persona di kotak "Sandbox Uji Coba" sebelah kanan sebelum dijadikan Default.',
    ],
    useCases: [
      {
        title: 'Mengkloning Gaya Closing CS Senior',
        situation:
          'CS senior punya cara halus menangani pelanggan yang bilang "harganya mahal ya", ingin ditiru oleh AI.',
        steps: [
          'Buka chat lama yang berhasil closing dari Inbox Chat → klik "Ambil Sample Latih".',
          'Pastikan bagian nama & nomor HP berubah menjadi [NAMA_CUSTOMER] / [NO_HP], beri tag "objection" lalu simpan.',
          'Buka menu "Latih Persona", pilih Persona utama, centang sample tersebut, lalu klik "Latih Persona".',
        ],
        result:
          'AI kini merespons keberatan harga dengan gaya ramah dan persuasif mirip CS senior Anda.',
      },
      {
        title: 'Uji Coba Persona Sebelum Live ke Pelanggan',
        situation:
          'Anda baru mengubah gaya bahasa menjadi lebih santai dan ingin memastikan tidak terlalu berlebihan.',
        steps: [
          'Di panel Sandbox menu Latih Persona, ketik contoh pertanyaan sulit: "Kok mahal banget sih di sini?"',
          'Klik "Uji Balasan" dan lihat draft jawaban serta referensi brosur RAG yang dipakai.',
        ],
        result:
          'Anda bisa mengevaluasi dan menyempurnakan prompt persona tanpa mengganggu pelanggan sungguhan.',
      },
    ],
    tips: [
      'Cukup kumpulkan 5–10 contoh percakapan terbaik per skenario (sapaan, tanya harga, komplain, closing) untuk hasil AI yang konsisten.',
    ],
  },

  leads: {
    tab: 'leads',
    title: 'Panduan Leads & CRM',
    subtitle: 'Kelola stage funnel, tag pelanggan & export CSV',
    summary:
      'Lihat seluruh prospek berdasarkan tahap pembelian (New, Cold, Warm, Hot, Negotiation, Closed Won/Lost) dan unduh laporan CSV untuk tim sales.',
    quickSteps: [
      'Gunakan filter Stage, Label/Tag, atau kotak pencarian untuk menyaring prospek.',
      'Ubah dropdown Stage secara manual bila ada update status dari luar WhatsApp (otomatis terkunci agar tidak diubah AI).',
      'Tambah atau hapus Label/Tag warna di panel atas sesuai kebutuhan kampanye toko.',
      'Klik "Export Leads CSV" di kanan atas untuk mengunduh rekap Excel/Spreadsheet.',
    ],
    useCases: [
      {
        title: 'Follow-Up Massal Prospek "Hot Lead" Akhir Minggu',
        situation:
          'Akhir minggu Anda ingin mengecek siapa saja pelanggan yang sudah siap bayar tapi belum transfer.',
        steps: [
          'Pilih filter Stage = "Hot" atau tag "Siap Closing".',
          'Lihat ringkasan minat produk & estimasi budget di setiap baris.',
          'Klik tombol buka chat di baris pelanggan tersebut untuk mengirim pengingat promo di Inbox Chat.',
        ],
        result:
          'Tidak ada prospek hangat yang terlupakan dan peluang closing mingguan meningkat.',
      },
      {
        title: 'Laporan Bulanan Tim Marketing / Manajemen',
        situation:
          'Manajer meminta data berapa prospek masuk bulan ini dan produk apa yang paling banyak diminati.',
        steps: [
          'Atur filter ke "Semua" lalu klik tombol "Export Leads CSV".',
          'Buka file `.csv` di Microsoft Excel atau Google Sheets.',
        ],
        result:
          'Seluruh data nomor, stage, minat, budget, dan catatan sales siap diolah menjadi laporan.',
      },
    ],
    tips: [
      'Mengubah Stage secara manual di Leads CRM atau Lead Inspector otomatis mengunci stage tersebut sehingga AI tidak akan menurunkan/mengubah labelnya.',
    ],
  },

  contacts: {
    tab: 'contacts',
    title: 'Panduan Kontak WhatsApp',
    subtitle: 'Simpan & sync buku alamat WA tanpa masuk ke learning AI',
    summary:
      'Kelola kontak WhatsApp tim CS secara 2 arah (sync ke buku alamat HP utama WhatsApp), sekaligus dijamin terisolasi penuh agar data pribadi kontak tidak pernah dipelajari AI.',
    quickSteps: [
      'Isi Nama Lengkap & Nomor WhatsApp (mis. 0812xxx atau 62812xxx) di form kiri lalu klik Simpan.',
      'Jika WhatsApp sedang terhubung, kontak otomatis sync ke HP; jika offline, klik "Sinkronkan Pending" saat sudah terhubung.',
      'Gunakan tombol "Chat" di sebelah kontak untuk langsung membuka ruang percakapan di Inbox.',
      'Klik "Export .vcf" bila ingin memindahkan seluruh kontak ke HP atau Google Contacts sekaligus.',
    ],
    useCases: [
      {
        title: 'Catat Nomor Reseller / Klien Baru Sebelum Chat',
        situation:
          'Sales mendapat kartu nama klien baru dari pameran dan ingin langsung menyimpan serta menghubungi lewat WA.',
        steps: [
          'Masukkan Nama, Nomor WA (format 08... otomatis dirapikan ke 62...), Perusahaan, dan Email.',
          'Klik "Simpan sebagai Kontak WhatsApp".',
          'Klik tombol "Chat" di daftar kontak untuk langsung menyapa di Inbox Chat.',
        ],
        result:
          'Kontak muncul di daftar WhatsApp HP CS dan chat di Inbox otomatis menampilkan nama resmi klien.',
      },
      {
        title: 'Menjaga Privasi Kontak VIP dari Training AI',
        situation:
          'Klien korporat memiliki nama pejabat & email sensitif yang tidak boleh dipelajari oleh LLM AI.',
        steps: [
          'Simpan kontak seperti biasa di menu Kontak WA.',
          'Jika suatu hari chat dengan klien tersebut diambil jadi sample latih, sistem firewall otomatis menyensor nama, nomor HP, nama perusahaan, dan email kontak.',
        ],
        result:
          'Kontak tetap sinkron dengan WhatsApp CS, namun data identitasnya 100% steril dari learning AI dan Knowledge Base.',
      },
    ],
    tips: [
      'Badge "Pending Sync" akan otomatis berubah menjadi "Synced WA" begitu koneksi WhatsApp di menu Tautkan WhatsApp aktif.',
    ],
  },

  knowledge: {
    tab: 'knowledge',
    title: 'Panduan Knowledge Base (RAG)',
    subtitle: 'Sumber fakta harga, katalog PDF, stok & FAQ resmi toko',
    summary:
      'Semua jawaban AI mengenai harga, spesifikasi produk, ongkir, dan syarat promo berasal dari dokumen yang Anda unggah di sini — bukan karangan AI.',
    quickSteps: [
      'Pilih kategori dokumen (Katalog Produk, FAQ, Aturan Promo, atau Kebijakan Toko).',
      'Upload file `.pdf`, `.txt`, atau `.md`, atau buat catatan teks cepat langsung di kanan.',
      'Tunggu proses pemotongan & indexing selesai.',
      'Uji pertanyaan di kotak "Uji Pencarian RAG" di bagian bawah untuk memastikan informasi ditemukan.',
    ],
    useCases: [
      {
        title: 'Update Katalog Promo Bulanan dalam 1 Menit',
        situation:
          'Bulan baru dimulai dan ada file PDF harga promo terbaru dari tim marketing.',
        steps: [
          'Hapus PDF katalog promo bulan lalu agar AI tidak memberi harga lama.',
          'Pilih kategori "Promo" → upload PDF katalog terbaru.',
          'Ketik "harga promo bulan ini" di kotak Uji Pencarian RAG untuk memastikan potongan teks terbaca rapi.',
        ],
        result:
          'Saat pelanggan bertanya harga promo di WhatsApp, AI langsung menjawab harga baru beserta badge sitasi brosur.',
      },
      {
        title: 'Menambahkan FAQ Dadakan (Tanpa Bikin File PDF)',
        situation:
          'Banyak pelanggan menanyakan jadwal pengiriman khusus libur nasional.',
        steps: [
          'Gunakan form "Tambah Catatan Pengetahuan" di sebelah kanan.',
          'Isi judul "Jadwal Pengiriman Libur", pilih kategori FAQ, tulis aturan singkatnya, lalu Simpan.',
        ],
        result:
          'AI langsung mengetahui jadwal terbaru tanpa Anda perlu repot membuat dokumen Word/PDF terlebih dahulu.',
      },
    ],
    tips: [
      'Hindari mengunggah PDF hasil scan foto yang tidak bisa diblok teksnya; gunakan PDF ekspor langsung atau salin teks pentingnya ke format TXT/MD.',
    ],
  },

  whatsapp: {
    tab: 'whatsapp',
    title: 'Panduan Tautkan WhatsApp & Simulator',
    subtitle: 'Scan QR WhatsApp bisnis & tes AI tanpa nomor sungguhan',
    summary:
      'Hubungkan akun WhatsApp tim Anda via QR Code (seperti WhatsApp Web), serta uji coba alur balasan AI lewat Simulator Chat sebelum dipakai ke pelanggan asli.',
    quickSteps: [
      'Klik tombol "Buat QR / Hubungkan WhatsApp" lalu scan QR menggunakan aplikasi WhatsApp di HP (Perangkat Tertaut).',
      'Tunggu hingga status berubah menjadi hijau "Terhubung".',
      'Gunakan panel Simulator di sisi kanan untuk mengetes bagaimana AI membalas chat calon pembeli.',
      'Klik "Buka di Inbox" dari Simulator untuk melatih alur Mixing Directive & kirim Media Drive.',
    ],
    useCases: [
      {
        title: 'Menghubungkan Akun WhatsApp CS di Awal Setup',
        situation:
          'Aplikasi baru pertama kali dipasang di komputer CS.',
        steps: [
          'Buka WhatsApp di HP CS → ketuk ikon titik tiga (Android) / Pengaturan (iPhone) → Perangkat Tertaut → Tautkan Perangkat.',
          'Arahkan kamera ke QR Code yang tampil di layar WA-Gemini.',
        ],
        result:
          'Status langsung "Terhubung", kontak buku alamat tersinkron, dan pesan baru otomatis masuk ke Inbox Chat.',
      },
      {
        title: 'Uji Alur Eskalasi AI Sebelum Live ke Pelanggan Asli',
        situation:
          'Anda ingin memastikan jika pelanggan marah/komplain, AI tidak menjawab sembarangan melainkan langsung eskalasi ke Supervisor.',
        steps: [
          'Isi kolom Simulator di kanan dengan nama tester dan pesan: "Barang saya rusak, saya mau minta refund sekarang!".',
          'Klik "Kirim Simulasi" lalu buka chat-nya di Inbox Chat.',
        ],
        result:
          'Terlihat chat masuk ke tab "Perlu Arahan" dengan draft sopan menunggu persetujuan supervisor, bukan langsung terkirim otomatis.',
      },
    ],
    tips: [
      'Jangan menutup paksa aplikasi saat scan QR berlangsung. Setelah terhubung sekali, sesi tersimpan otomatis sehingga login berikutnya langsung tersambung.',
    ],
  },

  settings: {
    tab: 'settings',
    title: 'Panduan Pengaturan AI (LLM & Keamanan)',
    subtitle: 'Pilih mesin AI (9Router / Gemini / ChatGPT / Claude) & jeda balas',
    summary:
      'Atur otak AI yang digunakan (mendukung 9Router tanpa risiko limit/ban serta BYOK API Key pribadi) dan aturan pengaman seperti jeda ketik & Auto-Pause.',
    quickSteps: [
      'Pilih Provider AI aktif: direkomendasikan 9Router (gratis/multi-provider lokal) atau BYOK Gemini / OpenAI / Claude.',
      'Klik "Cek Model 9Router" lalu klik "Test Koneksi API" sampai muncul status OK.',
      'Atur "Debounce (ms)" (mis. 2500 ms) agar AI menunggu pelanggan selesai mengetik beberapa chat berturut-turut.',
      'Aktifkan "Auto-Pause saat Human Membalas" & "Abaikan Chat Grup" untuk operasional aman.',
    ],
    useCases: [
      {
        title: 'Pindah Model AI Saat Kuota / Limit Tercapai',
        situation:
          'Model AI utama di 9Router sedang lambat atau kehabisan kuota di jam sibuk.',
        steps: [
          'Buka menu Pengaturan AI → pada bagian 9Router klik "Muat Daftar Model".',
          'Pilih model alternatif yang tersedia atau pindah sementara ke tab Gemini / ChatGPT menggunakan API key Anda.',
          'Klik "Test Koneksi API" → pastikan hijau OK → klik "Simpan Pengaturan".',
        ],
        result:
          'Tim CS langsung kembali dibantu AI dalam kurang dari 1 menit tanpa mengganggu chat yang sedang berjalan.',
      },
      {
        title: 'Mencegah AI Membalas Pesan Terpotong-potong',
        situation:
          'Pelanggan biasa mengetik 3 pesan terpisah: "Halo kak" → "Mau tanya" → "Harga paket A berapa?".',
        steps: [
          'Pastikan nilai Debounce diset di 2500–3500 ms.',
          'Simpan pengaturan.',
        ],
        result:
          'AI menunggu 2,5–3,5 detik sampai pesan beruntun selesai masuk, lalu membalas sekaligus dengan 1 jawaban utuh.',
      },
    ],
    tips: [
      'Gunakan fitur "Abaikan Chat Grup" agar AI sales tidak tiba-tiba ikut membalas percakapan di grup internal atau grup komunitas.',
    ],
  },

  guide: {
    tab: 'guide',
    title: 'Panduan Setup, Drive & Update',
    subtitle: 'Checklist kesiapan, Google Drive Workspace, Update App & Windows CS',
    summary:
      'Pusat instalasi awal dan pemeliharaan: periksa kelengkapan 5 langkah setup, hubungkan Google Drive Workspace, set Folder Default Media, cek pembaruan aplikasi, dan lihat panduan Windows.',
    quickSteps: [
      'Cek tab "Checklist Setup" sampai seluruh 5 indikator bercentang hijau.',
      'Di tab "Google Drive Workspace", upload client_secret.json (cukup sekali), klik "Sign in with Google", lalu klik "Buat Folder WA-Gemini-Workspace Otomatis" & pilih Folder Default Media Sales.',
      'Di tab "Cek Update Repo", klik "Cek Update Sekarang" bila ada versi baru dari GitHub.',
      'Buka tab "Panduan Windows CS" untuk membagikan cara install 1-klik ke PC tim CS baru.',
    ],
    useCases: [
      {
        title: 'Setup PC Laptop CS Baru dalam 5 Menit',
        situation:
          'Ada anggota tim CS baru yang baru dibelikan laptop Windows dan harus segera memakai WA-Gemini.',
        steps: [
          'Kirim file installer `WA-Gemini-Setup-x64.exe` (atau jalankan `WA-Gemini-QuickInstall.cmd`) ke laptop CS baru.',
          'Di menu Setup & Update → tab Google Drive Workspace, upload `client_secret.json` lalu klik "Sign in with Google" dengan akun Google Workspace tim.',
          'Pilih Shared Drive / Root Folder tim lalu klik Sinkronkan untuk menarik seluruh brosur RAG dan Persona AI tim.',
        ],
        result:
          'Laptop CS baru langsung memiliki brosur produk, gaya bicara AI, dan akses folder media promosi yang seragam dengan tim.',
      },
      {
        title: 'Backup & Sinkronkan Folder Media Sales Tim',
        situation:
          'Tim desain baru saja mengupload puluhan foto dan video produk promo ke Google Drive kantor.',
        steps: [
          'Buka tab "Google Drive Workspace" → lihat bagian "Folder Default Media Sales".',
          'Arahkan ke folder desain promo tersebut lalu klik "Jadikan Folder Default".',
          'Aktifkan juga Auto-Sync 24 Jam agar database SQLite dan Leads CSV ter-backup otomatis ke folder Backups/ Drive.',
        ],
        result:
          'Saat tim CS membuka Inbox Chat → tab Media Drive, seluruh materi promo terbaru langsung siap kirim.',
      },
    ],
    tips: [
      'Seluruh database chat lokal (wa-gemini.db) dan kredensial tetap aman tersimpan di folder data terpisah saat Anda melakukan upgrade versi aplikasi.',
    ],
  },
};
