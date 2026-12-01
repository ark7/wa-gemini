import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  HelpCircle,
  Monitor,
  QrCode,
  Router,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { DashboardSummary, MaskedSettings, WhatsAppStatus } from '../types';
import type { NavTab } from './Sidebar';

interface SetupGuideViewProps {
  summary: DashboardSummary | null;
  waStatus: WhatsAppStatus;
  settings: MaskedSettings | null;
  onNavigate: (tab: NavTab) => void;
}

function CopySnippet({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard permission error
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-900 p-3 text-slate-100">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
        <span>{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Tersalin' : 'Salin'}
        </button>
      </div>
      <pre className="overflow-x-auto text-xs leading-relaxed text-emerald-300">{code}</pre>
    </div>
  );
}

export function SetupGuideView({
  summary,
  waStatus,
  settings,
  onNavigate,
}: SetupGuideViewProps) {
  const aiReady =
    settings?.llm_provider === 'ninerouter'
      ? Boolean(settings.ninerouter_base_url)
      : settings?.llm_provider === 'gemini'
        ? Boolean(settings.gemini_api_key_set)
        : settings?.llm_provider === 'openai'
          ? Boolean(settings.openai_api_key_set)
          : Boolean(settings?.claude_api_key_set);

  const ragReady = (summary?.kpis.kbDocumentsCount || 0) > 0;
  const waReady = waStatus.status === 'connected';
  const personaReady = (summary?.kpis.trainingSamplesCount || 0) > 0;

  const steps = [
    {
      done: aiReady,
      title: '1. Hubungkan AI (9Router atau BYOK Key)',
      desc: 'Pastikan 9Router aktif di http://localhost:20128/v1 (atau masukkan API Key Gemini / ChatGPT / Claude), lalu klik "Test Koneksi".',
      actionLabel: 'Buka Pengaturan AI',
      tab: 'settings' as NavTab,
      icon: Router,
    },
    {
      done: ragReady,
      title: '2. Isi Sumber Data Penjualan (Knowledge RAG)',
      desc: 'Upload brosur PDF, daftar harga, promo, atau script closing (TXT/MD) agar AI menjawab akurat tanpa mengarang harga.',
      actionLabel: 'Buka Knowledge RAG',
      tab: 'knowledge' as NavTab,
      icon: BookOpen,
    },
    {
      done: waReady,
      title: '3. Tautkan WhatsApp Web (Scan QR)',
      desc: 'Buka WhatsApp di HP CS/toko → Perangkat Tertaut → Tautkan Perangkat → Scan QR Code (atau uji pakai Simulator dulu).',
      actionLabel: 'Buka Tautkan WhatsApp',
      tab: 'whatsapp' as NavTab,
      icon: QrCode,
    },
    {
      done: personaReady,
      title: '4. Latih Gaya Komunikasi AI dari Sample Chat Anonim (Opsional)',
      desc: 'Ambil potongan chat terbaik tanpa nama asli customer untuk melatih Persona agent agar gaya bahasanya persis seperti tim CS Anda.',
      actionLabel: 'Buka Latih Persona',
      tab: 'trainer' as NavTab,
      icon: Sparkles,
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-xs">
              <HelpCircle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Panduan Setup & Penggunaan Tim CS
              </h2>
              <p className="text-sm text-slate-500">
                Ikuti langkah berurutan di bawah ini untuk instalasi di Windows, koneksi 9Router,
                tautan WhatsApp Web, hingga operasional harian supervisor.
              </p>
            </div>
          </div>
        </div>

        {/* Live Readiness Checklist */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h3 className="mb-4 text-base font-bold text-slate-900">
            Checklist Kesiapan Sistem (Status Langsung)
          </h3>
          <div className="space-y-3">
            {steps.map((st) => {
              const Icon = st.icon;
              return (
                <div
                  key={st.title}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                    st.done
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {st.done ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                    )}
                    <div>
                      <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Icon className="h-4 w-4 text-slate-500" />
                        {st.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{st.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(st.tab)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {st.actionLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Windows Installation Guide for CS Team */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center gap-2.5">
            <Monitor className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Panduan Instalasi di PC Windows (Untuk Rekan Customer Service)
              </h3>
              <p className="text-xs text-slate-500">
                Aplikasi memakai SQLite bawaan Node.js 22 sehingga tidak perlu install Visual Studio
                Build Tools atau database eksternal.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-3 text-xs leading-relaxed text-slate-700">
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="font-bold text-slate-900">Langkah A — Install Node.js 22 LTS</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    Download installer Windows (<code>.msi</code>) versi <strong>Node.js 22 LTS</strong>{' '}
                    dari <code>https://nodejs.org</code> lalu klik Next sampai selesai.
                  </li>
                  <li>Buka Command Prompt (CMD) dan pastikan versi Node minimal v22.x.</li>
                </ol>
              </div>

              <div className="rounded-xl bg-slate-50 p-4">
                <p className="font-bold text-slate-900">Langkah B — Install & Jalankan 9Router</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>Install 9Router secara global lewat CMD.</li>
                  <li>
                    Jalankan perintah <code>9router</code>, lalu buka{' '}
                    <code>http://localhost:20128</code> di browser untuk menghubungkan provider AI
                    dan membuat combo (mis. <code>combostrike</code>).
                  </li>
                  <li>
                    Biarkan jendela CMD 9Router tetap terbuka selama tim CS bekerja.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl bg-slate-50 p-4">
                <p className="font-bold text-slate-900">
                  Langkah C — Install & Jalankan WA-Gemini (1 Klik)
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    Salin folder proyek <code>wa-gemini</code> ke PC Windows (mis.{' '}
                    <code>C:\wa-gemini</code>).
                  </li>
                  <li>
                    Klik ganda file <strong><code>install-windows.bat</code></strong> (cukup
                    dilakukan <strong>1 kali</strong> saat pertama kali setup).
                  </li>
                  <li>
                    Setiap hari saat CS mulai bekerja, cukup klik ganda{' '}
                    <strong><code>start-windows.bat</code></strong> — browser otomatis membuka{' '}
                    <code>http://localhost:3001</code>.
                  </li>
                </ol>
              </div>
            </div>

            <div className="space-y-3">
              <CopySnippet label="1. Cek Versi Node.js di Windows CMD" code="node -v" />
              <CopySnippet
                label="2. Install & Jalankan 9Router di Windows CMD"
                code={"npm install -g 9router\n9router"}
              />
              <CopySnippet
                label="3. Jalankan WA-Gemini Manual via CMD (Alternatif start-windows.bat)"
                code={"cd C:\\wa-gemini\nnpm start"}
              />
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <p className="font-bold">Tips Windows Firewall & Multi-PC:</p>
                <p className="mt-1">
                  Jika Windows Defender Firewall muncul saat pertama kali menjalankan{' '}
                  <code>node.exe</code>, pilih <strong>Allow access</strong> pada Private Networks.
                  Jika 9Router berjalan di PC server terpisah (bukan di PC CS yang sama), cukup ubah{' '}
                  <strong>Base URL 9Router</strong> di menu <strong>Pengaturan AI</strong> menjadi{' '}
                  <code>http://IP-PC-SERVER:20128/v1</code>.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Daily CS Workflow */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-bold text-slate-900">
              Panduan Operasional Harian Customer Service & Supervisor
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-4 text-xs text-slate-700 md:grid-cols-3">
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <p className="font-bold text-slate-900">Tab "Belum Dijawab" & "Perlu Arahan"</p>
              <p className="mt-1">
                Prioritaskan chat yang masuk ke 2 tab ini. Di mode <strong>Hybrid</strong>, AI sudah
                menyiapkan draft balasan + sitasi brosur RAG. Supervisor tinggal klik{' '}
                <strong>Kirim</strong> atau beri arahan tambahan.
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <p className="font-bold text-slate-900">Mixing Directive (Co-Pilot)</p>
              <p className="mt-1">
                Ketik arahan singkat di kolom Mixing Directive (mis.{' '}
                <em>"kasih diskon 10% khusus hari ini"</em>) lalu klik{' '}
                <strong>Susun dengan AI</strong>. AI akan menulis balasan rapi sesuai konteks chat
                dan Knowledge Base.
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
              <p className="font-bold text-slate-900">Mode Auto & Keamanan Akun WA</p>
              <p className="mt-1">
                Aktifkan mode <strong>Auto</strong> hanya untuk chat yang aman. Jika terjadi
                komplain berat atau customer minta bicara admin, AI otomatis eskalasi ke{' '}
                <strong>Perlu Arahan</strong>. Tombol <strong>Master AI: PAUSE</strong> di kiri bawah
                menghentikan semua auto-reply kapan saja.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
