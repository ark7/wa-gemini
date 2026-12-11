import type { NavTab } from '../components/Sidebar';

export interface GuideUseCase {
  id: string;
  featureBadge?: string;
  keywords?: string[];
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

export const MENU_ORDER: Array<{ tab: NavTab; shortLabel: string }> = [
  { tab: 'dashboard', shortLabel: 'Dashboard' },
  { tab: 'inbox', shortLabel: 'Inbox' },
  { tab: 'trainer', shortLabel: 'Persona' },
  { tab: 'leads', shortLabel: 'Leads' },
  { tab: 'contacts', shortLabel: 'Kontak' },
  { tab: 'knowledge', shortLabel: 'RAG' },
  { tab: 'whatsapp', shortLabel: 'WhatsApp' },
  { tab: 'settings', shortLabel: 'AI' },
  { tab: 'guide', shortLabel: 'Setup' },
];

export const USER_GUIDES: Record<NavTab, MenuGuide> = {
  dashboard: {
    tab: 'dashboard',
    title: 'Panduan Dashboard Supervisor',
    subtitle: 'Pantau antrean belum direspon, SLA tunggu & funnel leads',
    summary:
      'Ringkasan harian tim CS & Supervisor. Pastikan chat masuk yang belum direspon segera ditangani sesuai urutan waktu tunggu, cek status koneksi WhatsApp + Master AI, dan pantau pergerakan funnel prospek.',
    quickSteps: [
      'Cek kartu KPI "Belum Dijawab" dan "Perlu Arahan" di baris paling atas.',
      'Klik langsung chat di "Antrean Prioritas" (urut waktu tunggu terlama) untuk membuka Inbox Chat.',
      'Pantau grafik "Funnel Pelabelan Leads" (New → Hot → Closed Won) sebagai target follow-up harian.',
      'Pastikan indikator Status Koneksi WhatsApp hijau & Master AI aktif di panel kanan/sidebar bawah.',
    ],
    useCases: [
      {
        id: 'dashboard-sla',
        featureBadge: 'Antrean & SLA',
        keywords: ['sla', 'belum dijawab', 'belum direspon', 'antrean', 'prioritas', 'pagi', 'tunggu'],
        title: 'Briefing Pagi: Cek Chat Menggantung & SLA Tunggu',
        situation:
          'Pagi hari baru membuka WA-Gemini dan ada beberapa pesan masuk semalam yang belum sempat dibalas.',
        steps: [
          'Lihat kartu KPI "Belum Dijawab" dan panel "Antrean Prioritas" di bagian bawah Dashboard.',
          'Prioritaskan chat yang waktu tunggunya paling lama atau berlabel "Perlu Arahan".',
          'Klik langsung baris chat tersebut untuk melompat ke ruang Inbox Chat tanpa mencari manual.',
        ],
        result:
          'Seluruh chat semalam tertangani berurutan dari yang paling mendesak dalam hitungan menit.',
      },
      {
        id: 'dashboard-funnel',
        featureBadge: 'Funnel & Performa AI',
        keywords: ['funnel', 'leads', 'closing', 'hot', 'distribusi', 'auto ai', 'lonjakan'],
        title: 'Evaluasi Funnel Leads & Pembagian Beban AI saat Promo',
        situation:
          'Saat promo baru rilis, volume chat melonjak dan Supervisor ingin memantau perbandingan balasan AI vs manual.',
        steps: [
          'Cek kartu "Funnel Pelabelan Leads" untuk melihat berapa prospek masuk tahap Warm, Hot, dan Negotiation.',
          'Bandingkan porsi "Auto AI", "AI + Arahan Supervisor", dan "Manual" di kartu Distribusi Balasan.',
          'Klik "Lihat Semua Leads →" untuk menindaklanjuti prospek Hot secara terfokus.',
        ],
        result:
          'Tim CS fokus mengawal calon pembeli serius sementara pertanyaan rutin tetap ditangani cepat oleh AI.',
      },
    ],
    tips: [
      'Jika ada keadaan darurat (misalnya koreksi harga promo), klik Master AI: PAUSE di sidebar kiri bawah untuk menghentikan semua auto-reply seketika.',
    ],
  },

  inbox: {
    tab: 'inbox',
    title: 'Panduan Inbox Chat & Co-Pilot',
    subtitle: 'Tab Belum/Sudah Direspon, Filter Multi-Label, Mixing AI & Label WA',
    summary:
      'Pusat kerja harian Customer Service & Supervisor. Antrean dipisah tegas antara "Belum Direspon" dan "Sudah Direspon", lengkap dengan filter multi-label, pencarian nama/nomor/label, pengurutan SLA, Sync Nama WA (`+62` & `@lid`), Mixing Directive AI, Lampiran Lokal/Drive, serta Label 2-arah WA Business.',
    quickSteps: [
      'Mulai kerja dari tab utama "Belum Direspon" (terurut otomatis dari yang menunggu paling lama) sampai bersih (Inbox Zero).',
      'Gunakan chip label di atas daftar chat (bisa pilih lebih dari 1 label atau "Tanpa Label"), kotak cari (nama / 08... / nama label), dan dropdown Urutkan.',
      'Klik tombol "Sync" bila ada chat yang masih menampilkan nomor/ID agar nama tampilan & pemetaan +62/@lid ditarik ulang dari WhatsApp.',
      'Di ruang chat: pilih mode Auto / Hybrid / Manual, ketik Mixing Directive AI atau lampirkan brosur (📎), lalu atur Stage & Label WA di panel Lead & AI Inspector.',
    ],
    useCases: [
      {
        id: 'inbox-queue-filter',
        featureBadge: 'Antrean, Filter & Sort',
        keywords: [
          'belum direspon',
          'sudah direspon',
          'tab',
          'filter',
          'label',
          'tanpa label',
          'search',
          'cari',
          'sort',
          'urut',
          'sla',
          'inbox zero',
        ],
        title: 'Pisah Tab Belum/Sudah Direspon, Filter Multi-Label & Sorting SLA',
        situation:
          'Ada puluhan chat masuk sekaligus dan CS ingin fokus membalas chat berlabel tertentu tanpa tertukar dengan chat yang sudah dijawab.',
        steps: [
          'Pastikan tab utama berada di "Belum Direspon" (chip merah menunjukkan jumlah antrean yang menunggu respon CS/AI).',
          'Klik 1 atau beberapa chip label (misalnya "hot lead" dan "follow up") — daftar otomatis menampilkan chat yang cocok dengan salah satu label pilihan.',
          'Atau klik chip "Tanpa Label" untuk merapikan chat yang belum diklasifikasi, atau ketik nama label / nama customer / nomor "0812..." di kotak pencarian.',
          'Gunakan dropdown Urutkan untuk mengurutkan berdasarkan "Menunggu Terlama (SLA)", "Prioritas Leads (Hot → Cold)", "Unread Terbanyak", atau "Nama A → Z".',
          'Jika tab Belum Direspon sudah kosong (Inbox Zero), klik tombol cepat ke "Sudah Direspon" atau "Semua" untuk meninjau follow-up.',
        ],
        result:
          'CS tidak pernah melewatkan chat baru yang belum dibalas dan dapat memilah antrean berdasarkan label & prioritas dalam 1–2 klik.',
      },
      {
        id: 'inbox-modes-sync',
        featureBadge: 'Mode AI, Sync Nama & Privasi Dialog',
        keywords: [
          'sync',
          'nama',
          'lid',
          '+62',
          '08',
          'auto',
          'hybrid',
          'manual',
          'pause',
          'tandai selesai',
          'mode',
          'anonim',
          'customer service',
        ],
        title: 'Sync Nama User di List Chat vs Dialog Anonim (Customer / Customer Service)',
        situation:
          'CS perlu melihat nama asli pelanggan di daftar kiri agar tahu sedang berdiskusi dengan siapa, namun isi gelembung chat tetap anonim dengan istilah Customer & Customer Service.',
        steps: [
          'Klik tombol "Sync Nama" di header Antrean Chat CS (atau di menu Leads CRM / Kontak WA) untuk menarik nama kontak WA, peta @lid ↔ +62, serta profil bisnis ke daftar user di kiri.',
          'Di dalam dialog chat tengah, semua gelembung pesan tampil anonim menggunakan label "Customer" dan "Customer Service".',
          'Arahkan kursor ke gelembung pesan untuk **Edit pesan teks keluar** (batas 15 menit WhatsApp, otomatis tampil label `(diedit)`) atau **Hapus pesan** (pilih **Hapus untuk Semua Orang** untuk menarik di WhatsApp pelanggan, atau **Hapus di WA-Gemini Saja**). Edit & hapus dari WhatsApp Web juga tersinkron otomatis 2-arah.',
          'Gambar/stiker, video, voice note/audio, serta PDF/dokumen dalam dialog chat bisa langsung di-preview, di-play, dizoom, dibuka ke Doc/Sheet Viewer, atau diunduh.',
          'Pilih mode di header chat: AUTO, HYBRID, atau MANUAL; klik "Tandai Selesai" untuk memindahkannya ke Sudah Direspon.',
        ],
        result:
          'Daftar user jelas bagi CS, dialog chat tetap terjaga privasinya, dan seluruh media dapat dilihat/diputar layaknya chat WhatsApp asli.',
      },
      {
        id: 'inbox-mixing-media',
        featureBadge: 'Drag & Drop, Mixing AI & Doc/Sheet Viewer',
        keywords: [
          'mixing',
          'directive',
          'ai',
          'draft',
          'diskon',
          'lampiran',
          'foto',
          'pdf',
          'drive',
          'lokal',
          'brosur',
          'drag',
          'drop',
          'doc viewer',
          'sheet viewer',
          'copy',
          'excel',
          'xlsx',
          'docx',
          'google docs',
          'google sheets',
          'video',
          'emoji',
          'icon',
          'meme',
          'stiker',
        ],
        title: 'Drag & Drop Multi-Media, Auto-Preview Doc/Sheet Viewer, Video Player & Emoji/Meme',
        situation:
          'Pelanggan menanyakan detail harga/stok di Excel/Google Sheets atau syarat layanan di PDF/Word/Google Docs, dan Anda ingin langsung melihat isinya, menyalin jawaban, memutar video, atau mengirim file/emoji/meme dengan cepat.',
        steps: [
          'Buka tab "Lampiran" (Perangkat Lokal atau Google Drive) di panel kanan atas: cukup klik file .pdf, .docx, .txt, .md, .xlsx, .xls, .ods, .csv, Google Docs, atau Google Sheets — isinya otomatis tampil di "Doc Viewer" / "Sheet Viewer" (termasuk toggle Preview PDF visual untuk PDF hasil scan).',
          'Seret (drag & drop) satu atau banyak file sekaligus dengan format apapun (gambar, GIF, video .mp4/.mov/.webm/.mkv, audio, PDF, dokumen, ZIP) dari Sidebar Lokal, Google Drive, atau File Explorer langsung ke dialog chat untuk melihat thumbnail preview lalu mengirimnya.',
          'Video di dalam gelembung chat dapat langsung diputar inline, diperbesar lewat tombol "Perbesar" (Video Lightbox), atau diunduh; sedangkan klik ikon senyum (😊) di samping 📎 membuka pemilih Emoji / Icon (insert ke kursor) serta Meme & Stiker CS (bawaan atau unggah meme sendiri).',
          'Di Doc Viewer & Sheet Viewer: cari kata/baris, blok teks atau pilih baris tabel, klik "Copy", klik "Ke Chat", atau seret langsung teks/baris ke kotak balasan chat maupun kotak Mixing Directive AI.',
        ],
        result:
          'CS bisa membaca isi file secara instan, mengirim media format apapun via drag & drop, memutar video penuh di chat, dan membalas lebih ekspresif dengan emoji/meme dalam 1 layar.',
      },
      {
        id: 'inbox-lead-labels',
        featureBadge: 'Lead Inspector & Label WA',
        keywords: [
          'inspector',
          'stage',
          'label',
          'tag',
          'hot lead',
          'label baru',
          'wa business',
          'whatsapp web',
          'catatan',
        ],
        title: 'Pasang/Buat Label Kustom & Pantau Refleksi 2-Arah ke WhatsApp Web',
        situation:
          'Sedang melayani prospek di Inbox dan ingin langsung menandai sebagai "hot lead" agar muncul juga di aplikasi WhatsApp Business HP/Web.',
        steps: [
          'Lihat panel kanan "Lead & AI Inspector" → atur Stage Lead (otomatis terkunci bila diubah manual agar tidak diturunkan AI).',
          'Pada bagian "Tags / Label Pelanggan (Sync WA)", klik pil label yang tersedia atau klik "+ Label Baru" untuk membuat label dengan nama & warna pilihan saat itu juga.',
          'Label yang memiliki tanda sinkronisasi hijau ("✓ WA") otomatis dikirim ke akun WhatsApp Business sehingga label tersebut juga muncul di WhatsApp Web & HP CS.',
        ],
        result:
          'Status prospek dan label tersinkron rapi antara WA-Gemini dan WhatsApp Business asli tanpa input ganda.',
      },
      {
        id: 'inbox-ai-answer',
        featureBadge: 'AI Answer Global & Jeda Otomatis',
        keywords: [
          'ai answer',
          'auto answer',
          'otomatis',
          'jeda',
          'pause',
          'supervisor',
          'timeout',
          'mengetik',
          'global',
        ],
        title: 'AI Answer Otomatis Saat Supervisor Sibuk + Jeda Otomatis Saat Merespon',
        situation:
          'Anda ingin AI membantu menjawab chat customer sesuai Knowledge Base bila supervisor belum sempat membalas dalam durasi tertentu, namun langsung berhenti sementara begitu supervisor mulai mengetik.',
        steps: [
          'Di bar atas halaman **Inbox Chat**, aktifkan saklar **AI Answer** dan pilih durasi tunggu (mis. `30 dtk`, `1 mnt`, `2 mnt`, `5 mnt`, atau detik kustom).',
          'Jika **AI Answer NONAKTIF** (default), seluruh balasan 100% ditangani oleh supervisor (AI hanya menyusun draft manual bila diminta lewat Mixing Directive).',
          'Saat **AI Answer AKTIF** dan supervisor mulai mengetik, melampirkan file, atau klik Reply di kotak pesan, timer AI otomatis **dijeda sementara** dan di-reset penuh agar tidak menabrak balasan Anda.',
          'Jika supervisor akhirnya tidak jadi mengirim balasan melewati durasi tunggu tadi, AI otomatis aktif kembali untuk membantu menjawab sesuai Knowledge Base & batasan (atau eskalasi bila di luar wewenang).',
        ],
        result:
          'Customer selalu mendapat respons cepat tanpa risiko jawaban ganda saat supervisor sedang aktif mengetik.',
      },
    ],
    tips: [
      'Saat CS membalas manual di HP atau Inbox pada chat bermode Auto, chat otomatis berpindah ke Hybrid (jika Auto-Pause aktif) agar AI tidak menimpa percakapan Anda.',
      'Di dalam percakapan yang panjang, klik "Muat pesan lebih lama" di bagian atas timeline chat untuk membuka riwayat lama per halaman.',
    ],
  },

  trainer: {
    tab: 'trainer',
    title: 'Panduan Latih Persona AI',
    subtitle: 'Tiru gaya bahasa CS terbaik dari contoh chat anonim & uji di Sandbox',
    summary:
      'Ajari AI meniru nada bicara, sapaan hangat, dan cara menangani keberatan harga dari tim CS terbaik Anda menggunakan transkrip chat yang sudah disensor otomatis.',
    quickSteps: [
      'Ambil contoh chat bagus lewat tombol "Ambil Sample Latih" di Inbox Chat atau tempel percakapan di tab "Bank Sample Anonim".',
      'Pastikan sensor otomatis (nama asli, nomor HP, email, kontak WA) sudah rapi menjadi placeholder anonim.',
      'Buka tab "Latih Model Persona", pilih Persona (atau isi nama Persona baru), centang sample terbaik, lalu klik "Latih Persona".',
      'Uji hasilnya di panel "Sandbox Uji Persona" pada tab Daftar Persona sebelum menekan "Jadikan Default".',
    ],
    useCases: [
      {
        id: 'trainer-persona',
        featureBadge: 'Manajemen Persona',
        keywords: ['persona', 'default', 'prompt', 'tone', 'gaya', 'closing', 'latih ulang'],
        title: 'Mengelola, Mengedit Prompt & Mengatur Persona Default Tim',
        situation:
          'Anda ingin tim memiliki Persona standar untuk chat ramah dan bisa menyesuaikan System Prompt secara halus.',
        steps: [
          'Di tab "Daftar Persona", pilih kartu persona di kolom kiri untuk melihat Tone, Gaya Sapaan, Pola Closing, dan Penanganan Keberatan.',
          'Jika perlu penyesuaian aturan kecil, edit kotak "System Prompt Terkompilasi" lalu klik "Simpan Prompt".',
          'Klik "Jadikan Default" pada persona terbaik agar otomatis dipakai seluruh chat baru.',
        ],
        result:
          'Seluruh balasan AI mengikuti gaya komunikasi merek toko Anda secara konsisten.',
      },
      {
        id: 'trainer-anonymizer',
        featureBadge: 'Sample & Anonimizer',
        keywords: ['sample', 'anonim', 'sensor', 'import', 'paste', 'privasi', 'bank sample'],
        title: 'Ekstrak & Anonimisasi Sample Chat Tanpa Membocorkan Data Customer',
        situation:
          'Ada riwayat chat closing terbaik yang mengandung nama customer asli, nomor HP, atau info transfer.',
        steps: [
          'Buka tab "Bank Sample Anonim", tempel potongan dialog Customer/Admin (atau gunakan "Ambil Sample Latih" di Inbox).',
          'Klik "Proses & Preview Anonimisasi" — pastikan nama, nomor HP, email, dan kontak WA sudah tersensor menjadi [NAMA_CUSTOMER] / [NO_HP].',
          'Pilih kategori skenario (greeting / pricing / objection / closing) lalu simpan ke Bank Sample.',
        ],
        result:
          'Contoh percakapan berkualitas tersimpan aman untuk melatih AI tanpa risiko data pribadi customer ikut dipelajari.',
      },
      {
        id: 'trainer-sandbox',
        featureBadge: 'Sandbox Uji Balas',
        keywords: ['sandbox', 'uji', 'tes', 'keberatan', 'rag', 'few-shot'],
        title: 'Uji Gaya Bahasa & Referensi RAG di Sandbox Sebelum Live',
        situation:
          'Anda baru melatih ulang Persona dan ingin memeriksa kualitas jawabannya terhadap pelanggan yang menawar harga.',
        steps: [
          'Pilih persona di tab "Daftar Persona", lalu gulir ke kartu "Sandbox Uji Persona".',
          'Ketik simulasi chat sulit (mis. "Kak, ini harganya mahal banget ya, ada diskon?"), lalu klik "Uji Balas".',
          'Periksa teks balasan, jumlah few-shot sample yang dirujuk, dan sitasi brosur RAG yang terpakai.',
        ],
        result:
          'Kualitas jawaban terverifikasi aman dan persuasif sebelum dipakai ke nomor WhatsApp pelanggan asli.',
      },
    ],
    tips: [
      'Cukup siapkan 5–10 contoh sample terbaik per skenario (sapaan, tanya harga, keberatan, closing) untuk hasil Persona yang paling konsisten.',
    ],
  },

  leads: {
    tab: 'leads',
    title: 'Panduan Leads CRM & Label WA Business',
    subtitle: 'Kelola stage funnel, label kustom 2-arah WA Business, filter/sort & CSV',
    summary:
      'Pusat pengelolaan prospek dari pertama chat sampai Closing. Buat label kustom berwarna dengan refleksi 2-arah ke akun WhatsApp Business, saring beberapa label sekaligus, urutkan prioritas prospek, dan ekspor laporan CSV.',
    quickSteps: [
      'Buat, edit nama/warna, atau hapus label di panel "Kelola Label / Tags Leads" (otomatis disinkronkan jika terhubung ke WhatsApp Business).',
      'Gunakan tombol "Sync ke WA" jika ingin menarik label dari WhatsApp Business atau mendorong ulang label lokal yang tertunda.',
      'Pasang atau lepas label ke tiap prospek langsung dari chip "+ Label" pada kartu prospek atau dari Lead Inspector Inbox.',
      'Gunakan Filter Stage, Filter Multi-Label / "Tanpa Label", Pengurutan (Sorting), dan tombol "Export Leads CSV" untuk rekap.',
    ],
    useCases: [
      {
        id: 'leads-wa-labels',
        featureBadge: 'Label Kustom & Sync WA',
        keywords: [
          'label',
          'tag',
          'kustom',
          'custom',
          'warna',
          'sync',
          'wa business',
          'whatsapp',
          '2-arah',
          'hot lead',
        ],
        title: 'Buat Label Kustom & Sinkronkan 2-Arah ke WhatsApp Web / Business',
        situation:
          'Tim CS ingin menambah label khusus toko seperti "hot lead", "Menunggu Transfer", atau "Reseller VIP" agar muncul di WA-Gemini sekaligus di WhatsApp Web/HP.',
        steps: [
          'Di panel "Kelola Label / Tags Leads", ketik nama label baru, pilih warna (tersedia 20 warna palet resmi WhatsApp), lalu klik "Tambah Label".',
          'Untuk mengubah nama/warna label yang sudah ada, klik ikon edit pada chip label; perubahan otomatis tersinkron ke WA Business.',
          'Pada baris prospek di bawah, klik "+ Label" atau centang label "hot lead" — label tersebut otomatis terpasang di akun chat customer pada WhatsApp Web Anda.',
          'Jika sempat membuat label saat WhatsApp sedang putus atau baru membuat label langsung di HP, klik tombol "Sync ke WA" untuk menyamakan dua arah.',
        ],
        result:
          'Seluruh label prospek di WA-Gemini (misalnya "hot lead") tetap muncul identik di WhatsApp Web dan aplikasi HP WhatsApp Business.',
      },
      {
        id: 'leads-filter-export',
        featureBadge: 'Filter, Sort & Export CSV',
        keywords: ['filter', 'sort', 'urut', 'csv', 'export', 'excel', 'tanpa label', 'hot', 'stage'],
        title: 'Filter Multi-Label, Urutkan Prospek & Export Laporan CSV',
        situation:
          'Akhir pekan Supervisor ingin menindaklanjuti semua prospek berlabel "hot lead" / "Negosiasi" sekaligus menyerahkan rekap ke manajemen.',
        steps: [
          'Klik chip beberapa label di bar filter (atau "Tanpa Label" untuk mengecek prospek yang belum dikelompokkan) dan pilih Stage bila perlu.',
          'Pilih urutan pada dropdown Urutkan ("Update Terbaru", "Prioritas Stage Hot → New", "Nama A → Z", atau "Budget Tertinggi").',
          'Klik tombol Chat untuk membuka percakapan di Inbox, atau klik "Export Leads CSV" di kanan atas untuk mengunduh laporan ke Excel/Google Sheets.',
        ],
        result:
          'Daftar prospek terfilter presisi, tidak ada peluang closing yang tertinggal, dan laporan mingguan siap dalam sekali klik.',
      },
    ],
    tips: [
      'Catatan penting: Fitur Label native pada WhatsApp Web/HP hanya didukung oleh akun WhatsApp Business. Pada WA Personal biasa, label tetap bekerja penuh di dalam CRM WA-Gemini dengan badge "WA Personal (Lokal)".',
      'Mengubah Stage Lead secara manual otomatis mengunci stage tersebut agar AI tidak menurunkannya.',
    ],
  },

  contacts: {
    tab: 'contacts',
    title: 'Panduan Kontak WhatsApp (+62 & Privasi)',
    subtitle: 'Normalisasi +62 otomatis, Sync Nama WA, resolusi @lid & isolasi privasi AI',
    summary:
      'Simpan dan rapikan buku alamat pelanggan/reseller dengan format nomor Indonesia standar (+62), sinkronisasi nama tampilan WhatsApp Web + akun @lid, ekspor ke vCard (.vcf), dan jaminan penuh bahwa data kontak terisolasi dari training AI.',
    quickSteps: [
      'Masukkan nomor lokal format "0812..." atau "812..." maupun "62812..." — sistem otomatis menormalkannya ke kode wilayah Indonesia +62.',
      'Klik "Sync Nama dari WA" untuk menarik nama kontak & profil terbaru dari WhatsApp serta memperbarui nama chat yang masih berupa nomor atau @lid.',
      'Klik "Sinkronkan Pending" bila ada kontak yang dibuat saat WhatsApp sedang offline agar tersimpan ke buku alamat HP.',
      'Gunakan "Export .vcf" untuk mengunduh semua kontak ke buku alamat HP/Google Contacts dalam sekali klik.',
    ],
    useCases: [
      {
        id: 'contacts-sync-62',
        featureBadge: 'Sync Nama & Format +62',
        keywords: ['+62', '08', 'indonesia', 'kode wilayah', 'sync', 'nama', 'lid', 'vcf', 'export'],
        title: 'Sync Nama Customer WA, Resolusi @lid & Normalisasi Nomor +62',
        situation:
          'Saat baru menarik riwayat chat, beberapa pelanggan tampil dengan format nomor mentah atau ID @lid dan Anda ingin nama aslinya muncul rapi dengan format +62.',
        steps: [
          'Pastikan WhatsApp terhubung, lalu klik "Sync Nama dari WA" di kanan atas menu Kontak WA (atau tombol "Sync" di Inbox).',
          'Sistem mencocokkan data kontak Google/WA, nama profil WhatsApp, dan peta identitas @lid ↔ nomor +62.',
          'Saat menambah kontak baru dengan mengetik "081234567890", sistem otomatis mengganti awalan 0 menjadi "6281234567890" dan menampilkannya rapi sebagai "+62 812-3456-7890".',
        ],
        result:
          'Daftar kontak dan seluruh chat di Inbox tampil dengan nama asli pelanggan dan nomor berstandar kode negara Indonesia (+62).',
      },
      {
        id: 'contacts-privacy',
        featureBadge: 'Kontak CRM & Firewall Privasi',
        keywords: ['privasi', 'isolasi', 'firewall', 'sensor', 'tambah kontak', 'vip', 'training'],
        title: 'Menambah Kontak VIP dengan Jaminan Isolasi dari Learning AI',
        situation:
          'Anda perlu menyimpan nama pejabat/klien VIP beserta perusahaan dan emailnya tanpa khawatir data tersebut ikut masuk ke memori atau RAG AI.',
        steps: [
          'Isi Nama Lengkap, Nomor WA, Perusahaan, dan Email pada form "Tambah Kontak Baru", lalu klik "Simpan sebagai Kontak WhatsApp".',
          'Saat chat klien tersebut dipantau atau dijadikan sample latih, Privacy Firewall otomatis menyensor seluruh data kontak (nama, nomor HP, perusahaan, email).',
        ],
        result:
          'Buku alamat CS sinkron 2 arah ke WhatsApp dan terorganisir rapi, namun data sensitif klien 100% steril dari LLM AI.',
      },
    ],
    tips: [
      'Jika Anda mengetik nomor "08..." saat mencari atau menambah kontak, WA-Gemini otomatis memadankannya dengan nomor "+628..." di database.',
    ],
  },

  knowledge: {
    tab: 'knowledge',
    title: 'Panduan Knowledge Base (RAG)',
    subtitle: 'Dokumen lokal, Playbook teks & Sumber Eksternal URL / API / Webhook',
    summary:
      'Semua fakta harga, promo, stok, SOP, dan syarat layanan yang dikutip AI saat membalas pelanggan berasal dari Knowledge Base RAG. Selain upload PDF/TXT/MD dan catatan manual, Anda kini dapat menarik dan menyinkronkan data langsung dari URL website/dokumen, REST API endpoint, maupun Webhook realtime.',
    quickSteps: [
      'Upload file `.pdf`, `.txt`, atau `.md` atau tulis catatan cepat di bagian atas.',
      'Untuk data dinamis dari web, katalog online, ERP/CRM, atau sistem internal kantor, buka panel "Tarik Sumber Data Eksternal ke RAG (URL / API / Webhook)".',
      'Gunakan tombol "Sync Sekarang" untuk menarik ulang pembaruan harga/stok dari URL atau API kapan saja.',
      'Uji pertanyaan pelanggan di panel "Uji Pencarian RAG" di bagian bawah untuk memastikan fakta terbaca akurat.',
    ],
    useCases: [
      {
        id: 'knowledge-upload',
        featureBadge: 'Upload File & Playbook',
        keywords: ['upload', 'pdf', 'txt', 'md', 'markdown', 'catatan', 'brosur', 'katalog'],
        title: 'Upload Brosur PDF/TXT/MD & Tambah Catatan FAQ Cepat',
        situation:
          'Ada daftar harga PDF bulanan dari tim marketing dan informasi jadwal pengiriman libur yang harus segera dijawab AI.',
        steps: [
          'Pilih kategori data (mis. Katalog Produk & Harga atau Promo & Diskon), lalu pilih file `.pdf`, `.txt`, atau `.md` (maks. 15 MB).',
          'Untuk info cepat tanpa membuat PDF, gunakan form "Tambah Catatan / Playbook Cepat", beri judul dan tulis poin faktanya, lalu klik "Simpan & Indeks ke RAG".',
          'Hapus dokumen lama yang sudah kedaluwarsa agar AI tidak mengutip harga bulan lalu.',
        ],
        result:
          'Dalam hitungan detik dokumen terpecah (chunking) dan terindeks sehingga AI siap mengutip info terbaru lengkap dengan sitasi.',
      },
      {
        id: 'knowledge-external-sources',
        featureBadge: 'URL, API Endpoint & Webhook',
        keywords: [
          'url',
          'website',
          'html',
          'api',
          'endpoint',
          'bearer',
          'token',
          'basic',
          'header',
          'parameter',
          'query',
          'webhook',
          'hmac',
          'secret',
          'json',
          'replace',
          'append',
        ],
        title: 'Tarik Data RAG dari URL Web, API Endpoint (Bearer/Auth/Param) & Webhook',
        situation:
          'Data katalog produk, promo, atau stok tersimpan di halaman website, Google Docs/PDF publik, REST API ERP/toko, atau sistem backend yang siap mendorong update via webhook.',
        steps: [
          'Pada panel "Tarik Sumber Data Eksternal ke RAG":',
          '• Tab **Tarik URL**: masukkan URL halaman web (`https://...` atau link PDF/JSON/TXT), pilih kategori & mode (Replace agar dokumen lama diperbarui otomatis), lalu klik Simpan & Tarik Data.',
          '• Tab **API Endpoint**: pilih Method (GET/POST/PUT), isi Query Parameter, pilih tipe Autentikasi (**Tanpa Auth**, **Bearer Token**, **API Key di Header/Query**, **Basic Auth**, atau **Custom Headers JSON**), isi Body JSON bila POST, dan opsional **JSON Data Path** (mis. `data.items`) agar hanya field penting yang diindeks.',
          '• Tab **Webhook Push**: buat endpoint webhook unik siap pakai (`/api/knowledge/webhook/:slug`) lengkap dengan Auth (**Bearer**, **X-Webhook-Secret**, **Query `?secret=`**, atau **HMAC-SHA256**), salin URL & secret-nya ke sistem pengirim (mis. n8n/Zapier/ERP), dan pilih mode Replace atau Append.',
        ],
        result:
          'Knowledge Base RAG selalu mutakhir mengikuti website, API backend, atau notifikasi webhook realtime tanpa CS perlu upload PDF berulang kali.',
      },
      {
        id: 'knowledge-rag-test',
        featureBadge: 'Retrieval Tester',
        keywords: ['uji', 'tes', 'test', 'retrieval', 'skor', 'pencarian', 'rag'],
        title: 'Uji Pencarian RAG Sebelum Dipakai Menjawab Pelanggan',
        situation:
          'Anda baru mengunggah brosur atau menarik API katalog baru dan ingin memastikan AI menemukan jawaban yang tepat.',
        steps: [
          'Gulir ke kartu "Uji Pencarian RAG (Retrieval Tester)" di bawah panel sumber.',
          'Ketik contoh pertanyaan pelanggan, misalnya: "berapa harga paket pro dan apakah ada promo?" lalu klik "Uji RAG".',
          'Periksa daftar potongan dokumen (chunk) yang muncul dan skor kemiripannya.',
        ],
        result:
          'Anda langsung tahu apakah informasi penting sudah terindeks dengan benar atau perlu diperjelas di dokumen sumber.',
      },
    ],
    tips: [
      'Untuk URL/API yang isinya sering berubah (mis. daftar stok harian), gunakan mode "Ganti (Replace)" agar chunk lama otomatis tergantikan oleh tarikan terbaru tanpa menumpuk data ganda.',
      'Jika mengunggah PDF, pastikan PDF berisi teks asli (bukan gambar hasil scan kamera) agar sistem dapat mengekstrak teksnya secara akurat.',
    ],
  },

  whatsapp: {
    tab: 'whatsapp',
    title: 'Panduan Tautkan WhatsApp & Simulator',
    subtitle: 'Scan QR, Full History Sync, Reset Sesi QR & Simulator Chat',
    summary:
      'Hubungkan akun WhatsApp tim Anda via QR Code dengan sinkronisasi penuh riwayat chat bertahap (tanpa memicu AI membalas chat lama), lengkap dengan diagnostik error koneksi (408/428/405), tombol Reset Sesi QR, dan Simulator uji tanpa HP.',
    quickSteps: [
      'Klik "Tampilkan QR Code" lalu pindai dari HP CS: WhatsApp → Titik Tiga / Pengaturan → Perangkat Tertaut → Tautkan Perangkat.',
      'Jika QR gagal muncul atau muncul kode error (408 / 428 / 405), periksa Status Diagnostik Koneksi lalu klik "Reset Sesi & Buat QR Baru".',
      'Setelah status hijau "CONNECTED", pantau indikator History Sync yang memuat seluruh chat & pesan ke Inbox secara bertahap.',
      'Gunakan "Simulator Pesan Customer" di kanan untuk mengetes alur AI, RAG, & label sebelum memakai nomor sungguhan.',
    ],
    useCases: [
      {
        id: 'whatsapp-qr-reset',
        featureBadge: 'QR Pairing, Sync & Reset Sesi',
        keywords: [
          'qr',
          'scan',
          'reset',
          'sesi',
          '408',
          '428',
          '405',
          'timeout',
          'terminated',
          'history',
          'sync',
          'tautkan',
        ],
        title: 'Tautkan QR WhatsApp, Full History Sync & Reset Sesi saat Error 408/428/405',
        situation:
          'Ingin menautkan perangkat baru atau muncul kendala "Koneksi terputus (kode 408 / 428 / 405)" sehingga QR code belum muncul.',
        steps: [
          'Klik "Tampilkan QR Code" — sistem akan mengambil versi WhatsApp Web terbaru (prioritas IPv4 stabil) dan menampilkan QR dalam 1–3 detik.',
          'Jika koneksi sempat terputus atau sesi lama korup (error 408 timeout / 428 terminated / 401 logged out), pastikan internet PC tidak memblokir `web.whatsapp.com`, lalu klik tombol **"Reset Sesi & Buat QR Baru"**.',
          'Setelah scan berhasil, biarkan proses **History Sync** berjalan di background: seluruh daftar chat lama & pesannya masuk ke Inbox Chat secara bertahap dan aman (AI tidak akan membalas chat masa lalu).',
        ],
        result:
          'Koneksi WhatsApp tersambung stabil, riwayat chat lama langsung bisa dicari dan dikelola di Inbox, serta sesi login tersimpan otomatis.',
      },
      {
        id: 'whatsapp-simulator',
        featureBadge: 'Simulator Customer',
        keywords: ['simulator', 'tes', 'simulasi', 'tanpa hp', 'eskalasi', 'uji'],
        title: 'Uji Alur AI, Draft Hybrid & Label Leads di Simulator (Tanpa HP)',
        situation:
          'Anda ingin memastikan respons AI terhadap pertanyaan promo atau komplain customer bekerja tepat sebelum menghubungkan nomor WhatsApp kantor.',
        steps: [
          'Di panel kanan "Simulator Pesan Customer", isi Nomor HP simulasi (format 628... atau 08...), Nama Customer, dan isi pesan uji (mis. komplain atau tanya harga).',
          'Klik "Kirim Simulasi" → sistem memproses chat persis seperti pesan WhatsApp asli.',
          'Klik "Buka Chat Ini di Inbox" untuk melihat posisi tab (Belum Direspon / Perlu Arahan), draft AI, sitasi RAG, dan tag otomatis.',
        ],
        result:
          'Tim dapat melatih dan menguji skenario penjualan maupun komplain tanpa risiko mengganggu pelanggan sungguhan.',
      },
    ],
    tips: [
      'Setelah satu kali berhasil scan QR, sesi tersimpan otomatis di folder data lokal sehingga saat aplikasi dijalankan ulang besok Anda langsung terhubung tanpa scan ulang.',
    ],
  },

  settings: {
    tab: 'settings',
    title: 'Panduan Pengaturan AI & Keamanan',
    subtitle: '9Router Gateway, BYOK Multi-LLM (Gemini/ChatGPT/Claude) & Guardrails',
    summary:
      'Konfigurasikan mesin AI pilihan Anda — mendukung 9Router Gateway lokal/LAN maupun API Key pribadi (Gemini, OpenAI, Claude) yang tersimpan lokal — serta atur pengaman operasional seperti Auto-Pause dan Debounce.',
    quickSteps: [
      'Pilih Provider AI aktif: 9Router (direkomendasikan untuk gateway lokal/LAN) atau Gemini / OpenAI / Claude (BYOK).',
      'Klik "Test Koneksi" sampai muncul status hijau Berhasil beserta latensi (ms).',
      'Atur "Mode Otomatisasi & Guardrails" (mode default chat baru, Debounce 2500–3500 ms, Auto-Pause saat human membalas, Abaikan Grup).',
      'Lengkapi "Identitas Bisnis & Playbook Closing" lalu klik "Simpan Pengaturan".',
    ],
    useCases: [
      {
        id: 'settings-provider',
        featureBadge: 'Provider AI & 9Router',
        keywords: ['9router', 'gemini', 'openai', 'chatgpt', 'claude', 'api key', 'byok', 'model', 'test koneksi'],
        title: 'Hubungkan 9Router / BYOK API Key & Pindah Model saat Limit',
        situation:
          'Menghubungkan WA-Gemini ke server 9Router kantor atau mengganti model AI saat jam sibuk.',
        steps: [
          'Untuk **9Router**: pastikan 9Router berjalan (default `http://localhost:20128/v1` atau IP PC server kantor `http://IP-SERVER:20128/v1`), lalu klik **"Muat Daftar Model"** dan pilih model/combo.',
          'Untuk **BYOK** (Gemini / ChatGPT / Claude): pilih radio providernya dan masukkan API Key Anda (disimpan aman terenkripsi/lokal di SQLite perangkat ini).',
          'Klik **"Test Koneksi"**, pastikan muncul hasil **Berhasil**, lalu klik **"Simpan Pengaturan"**.',
        ],
        result:
          'Mesin AI aktif terhubung dan tim CS siap dibantu drafting serta auto-reply di seluruh percakapan.',
      },
      {
        id: 'settings-safety',
        featureBadge: 'Keamanan & Debounce',
        keywords: ['debounce', 'auto-pause', 'grup', 'guardrail', 'spam', 'hybrid', 'aman'],
        title: 'Mencegah Chat Terpotong (Debounce) & Mengamankan Percakapan CS',
        situation:
          'Pelanggan mengetik pesan terpecah ("Halo kak" → "Mau tanya" → "Harga berapa?") atau CS sering mengambil alih chat secara manual.',
        steps: [
          'Pada bagian "Mode Otomatisasi & Guardrails", atur **Debounce Pesan Beruntun** di kisaran `2500`–`3500` ms.',
          'Pastikan **"Auto-Pause saat Human Membalas"** aktif (AI otomatis pause ke Hybrid bila CS membalas dari HP/Inbox) dan **"Abaikan Chat Grup"** aktif.',
          'Klik **"Simpan Pengaturan"**.',
        ],
        result:
          'AI menunggu pelanggan selesai mengetik rentetan pesan sebelum merangkai 1 jawaban utuh, dan tidak pernah ikut nimbrung di chat grup maupun menimpa balasan manual CS.',
      },
      {
        id: 'settings-sla-alarm',
        featureBadge: 'Alarm & Warning SLA Preset',
        keywords: [
          'sla',
          'alarm',
          'warning',
          'notifikasi',
          'preset',
          'eskalasi',
          'terlambat',
          'belum dibalas',
          'nomor tujuan',
        ],
        title: 'Atur Alarm & Warning WhatsApp Multi-Level untuk Pesan Belum Tertangani',
        situation:
          'Anda ingin supervisor atau manager otomatis menerima pesan WhatsApp peringatan bila ada chat customer yang belum dibalas melewati batas menit tertentu.',
        steps: [
          'Gulir ke panel **"Alarm & Warning SLA Pesan Belum Tertangani"** di halaman Pengaturan.',
          'Pilih salah satu **Preset bawaan** (Respon Cepat CS, Ketat/Promo, Santai) atau buat **Preset Baru** sesuai jam operasional toko.',
          'Isi **Nomor WhatsApp Tujuan Alarm** (mis. `0812...` atau `62812...`) pada tiap level (Info / Warning / Alarm Kritis), sesuaikan durasi menit & template pesan, lalu uji dengan tombol **"Tes Kirim WA"**.',
          'Aktifkan saklar **Alarm SLA** dan klik **"Simpan Alarm SLA"**; pantau riwayat pengiriman di tabel Riwayat Pengiriman Alarm.',
        ],
        result:
          'Tidak ada lagi chat prospek yang terlewat berjam-jam karena tim langsung menerima peringatan bertahap ke nomor WhatsApp yang ditunjuk.',
      },
    ],
    tips: [
      'Gunakan mode default "Hybrid" pada hari-hari pertama operasional agar tim CS terbiasa memeriksa draft AI sebelum beralih ke "Auto" untuk pertanyaan rutin.',
    ],
  },

  guide: {
    tab: 'guide',
    title: 'Panduan Setup, Google Drive & Windows',
    subtitle: 'Checklist 5 langkah, Google Drive Workspace, Update App & Tray/Port Windows',
    summary:
      'Pusat penyiapan awal dan pemeliharaan aplikasi: cek kesiapan 5 komponen utama, hubungkan Google Drive Workspace tim CS, pantau pembaruan rilis GitHub, serta ikuti panduan instalasi Windows `.exe` termasuk pengaturan URL/Port Startup & System Tray.',
    quickSteps: [
      'Pastikan seluruh 5 langkah pada tab "Checklist Setup" sudah bercentang hijau.',
      'Hubungkan Google Sign-In pada tab "Google Drive Workspace", buat/pilih folder Workspace, dan pilih Folder Default Media Sales.',
      'Cek pembaruan aplikasi kapan saja di tab "Cek Update Repo".',
      'Di PC Windows CS, manfaatkan Splash Form / menu System Tray "Ganti URL / Port Server..." bila port 3001 bentrok atau perlu terhubung ke server kantor.',
    ],
    useCases: [
      {
        id: 'guide-checklist',
        featureBadge: 'Checklist & Operasional',
        keywords: ['checklist', 'setup', 'awal', 'hari pertama', 'operasional', 'siap'],
        title: 'Menyiapkan WA-Gemini dari Nol sampai Siap Pakai CS',
        situation:
          'Baru menginstal WA-Gemini di laptop tim CS baru dan ingin memastikan semua bagian siap digunakan.',
        steps: [
          'Buka tab **Checklist Setup** dan ikuti urutan 1 s/d 5: AI Provider → Google Drive → Knowledge RAG → Tautkan WhatsApp → Latih Persona (opsional).',
          'Klik tombol aksi di setiap langkah hingga indikator lingkaran berubah menjadi centang hijau.',
          'Ikuti ringkasan "Panduan Operasional Harian" di bagian bawah checklist bersama tim CS.',
        ],
        result:
          'Dalam kurang dari 10 menit seluruh tim CS memiliki setup standar dan seragam.',
      },
      {
        id: 'guide-gdrive',
        featureBadge: 'Google Drive Workspace',
        keywords: ['drive', 'gdrive', 'oauth', 'client_secret', 'backup', 'archive', 'media sales', 'sync'],
        title: 'Sinkronisasi RAG, Persona, Backup SQLite & Media Sales via Google Drive',
        situation:
          'Tim membutuhkan satu folder bersama di Google Drive untuk berbagi brosur RAG, materi foto/video promo, dan backup database otomatis.',
        steps: [
          'Buka tab **"Google Drive Workspace"** → jika belum tersambung, impor file `client_secret_*.json` (bila belum tersedia bawaan) lalu klik **"Sign in with Google"**.',
          'Klik **"Buat Otomatis"** untuk membuat folder `WA-Gemini-Workspace` beserta 5 subfolder (`Knowledge-RAG/`, `Personas-Samples/`, `Backups/`, `Chat-Archives/`, `Media-Sales/`).',
          'Pada kartu **"Folder Default Media Sales"**, pilih folder desain promo agar tim CS bisa langsung melampirkan foto/video dari panel **Lampiran → Google Drive** di Inbox.',
          'Atur jadwal **Auto-Sync 6 atau 24 Jam** agar database chat (`wa-gemini.db`) & Leads CSV ter-backup aman ke Drive.',
        ],
        result:
          'Materi brosur & media tim selalu seragam di setiap laptop CS dan database harian aman ter-backup otomatis ke Google Drive.',
      },
      {
        id: 'guide-windows-update',
        featureBadge: 'Windows .exe, Port & Auto-Update',
        keywords: [
          'windows',
          'exe',
          'installer',
          'portable',
          'port',
          'url',
          'splash',
          'tray',
          'update',
          'appdata',
          'bentrok',
        ],
        title: 'Instalasi .exe, Intervensi URL/Port Startup, System Tray & Update Aplikasi',
        situation:
          'Menjalankan aplikasi Windows `.exe` di laptop CS — termasuk ketika port `3001` sedang dipakai aplikasi lain, ingin menghubungkan ke server kantor, atau memperbarui versi aplikasi.',
        steps: [
          'Install `WA-Gemini-Setup-<versi>-x64.exe` (atau jalankan `WA-Gemini-Portable-<versi>-x64.exe` tanpa install). Jika SmartScreen muncul, klik **More info → Run anyway**.',
          'Jika saat startup port default `3001` terpakai atau server lambat merespons, jendela splash otomatis menawarkan **rekomendasi port kosong** serta **Form Intervensi URL / Port** (untuk menjalankan di port lokal lain atau mengarahkan UI desktop ke alamat server LAN kantor).',
          'Saat aplikasi berjalan di background (atau ditutup ke `X`), klik kanan ikon **WA-Gemini di Windows System Tray** → pilih **"Ganti URL / Port Server..."** kapan saja tanpa edit file konfigurasi.',
          'Untuk melihat versi terpasang & update: lihat pil versi (`vX.Y.Z`) di header maupun kotak **Versi Aplikasi** di Sidebar kiri bawah, atau klik tombol mini **"Cek"**. Saat ada versi baru, banner notifikasi update otomatis muncul di bagian atas layar — klik **"Lihat & Update"** → **"Download & Install Update (.exe)"**. Database & sesi WA di `%APPDATA%\\WA-Gemini\\data` otomatis ter-backup dan tetap aman.',
        ],
        result:
          'Tim CS bisa menginstal, mengatasi bentrok port secara visual, mengganti server via System Tray, dan update ke versi baru tanpa bantuan teknisi/CMD.',
      },
    ],
    tips: [
      'Seluruh database chat lokal (wa-gemini.db), kredensial, dan sesi login WhatsApp tersimpan di `%APPDATA%\\WA-Gemini\\data` (terpisah dari folder program) sehingga tidak pernah hilang saat upgrade versi.',
    ],
  },
};
