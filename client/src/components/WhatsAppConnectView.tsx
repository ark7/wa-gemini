import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  LogOut,
  MessageSquarePlus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatIndonesianPhone } from '../lib/phone';
import type { WhatsAppStatus } from '../types';
import { GuideHelpButton } from './GuideHelpButton';

interface WhatsAppConnectViewProps {
  waStatus: WhatsAppStatus;
  onStatusChange: (status: WhatsAppStatus) => void;
  onOpenChat: (jid: string) => void;
  onOpenInbox?: () => void;
}

export function WhatsAppConnectView({
  waStatus,
  onStatusChange,
  onOpenChat,
  onOpenInbox,
}: WhatsAppConnectViewProps) {
  const [loading, setLoading] = useState(false);
  const [simPhone, setSimPhone] = useState('6281299887766');
  const [simName, setSimName] = useState('Budi Santoso');
  const [simText, setSimText] = useState(
    'Halo kak, boleh info harga paket paling laris dan apakah ada promo hari ini?',
  );
  const [simLoading, setSimLoading] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (waStatus.status !== 'connecting' && waStatus.status !== 'qr') return;
    const timer = setInterval(() => {
      api.getWhatsappStatus().then(onStatusChange).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [waStatus.status, onStatusChange]);

  const handleConnect = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.connectWhatsapp();
      onStatusChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai koneksi');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.logoutWhatsapp();
      onStatusChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memutuskan tautan');
    } finally {
      setLoading(false);
    }
  };

  const handleResetSession = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.resetWhatsappSession();
      onStatusChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset sesi WhatsApp');
    } finally {
      setLoading(false);
    }
  };

  const handleSimulate = async (e: FormEvent) => {
    e.preventDefault();
    if (!simPhone.trim() || !simName.trim() || !simText.trim()) return;
    setSimLoading(true);
    setSimFeedback(null);
    setError(null);
    try {
      const res = await api.simulateIncoming({
        phone: simPhone.trim(),
        name: simName.trim(),
        text: simText.trim(),
        immediate: true,
      });
      setSimFeedback(`Pesan simulasi masuk untuk ${res.conversation.name}!`);
      onOpenChat(res.conversation.jid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim simulasi');
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Tautkan WhatsApp Web</h2>
            <p className="text-sm text-slate-500">
              Scan QR Code dari aplikasi WhatsApp di HP Anda agar AI dan Supervisor bisa membaca &amp;
              membalas pesan secara real-time.
            </p>
          </div>
          <GuideHelpButton
            tab="whatsapp"
            topicId="whatsapp-qr-reset"
            label="Panduan QR & Reset Sesi"
          />
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* QR Code Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <QrCode className="h-5 w-5 text-emerald-600" />
                <h3 className="font-semibold text-slate-900">Perangkat Tertaut (Multi-Device)</h3>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  waStatus.status === 'connected'
                    ? 'bg-emerald-100 text-emerald-700'
                    : waStatus.status === 'qr'
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {waStatus.status.toUpperCase()}
              </span>
            </div>

            <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6">
              {waStatus.status === 'connected' && waStatus.account ? (
                <div className="space-y-3 text-center">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
                  <div>
                    <p className="text-lg font-bold text-slate-900">WhatsApp Web Terhubung</p>
                    <p className="text-sm text-slate-600">
                      Akun: <strong>{waStatus.account.name}</strong> (
                      {formatIndonesianPhone(waStatus.account.phone)})
                    </p>
                  </div>
                  <p className="text-xs text-slate-500">
                    Sesi tersimpan otomatis. Riwayat chat & pesan baru langsung masuk ke Inbox Chat.
                  </p>
                  {waStatus.historySync &&
                    (waStatus.historySync.syncing || waStatus.historySync.syncedChats > 0) && (
                      <div className="mx-auto max-w-md space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                        {waStatus.historySync.syncing ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600" />
                              {waStatus.historySync.recentReady
                                ? 'Halaman terbaru siap di Inbox · Sinkron arsip'
                                : 'Memuat halaman chat terbaru...'}
                              {waStatus.historySync.totalPages && waStatus.historySync.totalPages > 1
                                ? ` hal. ${Math.min(waStatus.historySync.currentPage || 1, waStatus.historySync.totalPages)}/${waStatus.historySync.totalPages}`
                                : ''}
                              {waStatus.historySync.progress !== null
                                ? ` (${waStatus.historySync.progress}%)`
                                : ''}{' '}
                              · {waStatus.historySync.syncedChats} chat,{' '}
                              {waStatus.historySync.syncedMessages} pesan
                            </span>
                            {waStatus.historySync.progress !== null && (
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                                <div
                                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                                  style={{
                                    width: `${Math.min(100, Math.max(4, waStatus.historySync.progress))}%`,
                                  }}
                                />
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="font-medium">
                            Sinkronisasi selesai: {waStatus.historySync.syncedChats} chat,{' '}
                            {waStatus.historySync.syncedMessages} pesan dimuat
                          </span>
                        )}
                      </div>
                    )}
                  {onOpenInbox && (
                    <button
                      type="button"
                      onClick={onOpenInbox}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Buka Inbox Chat
                    </button>
                  )}
                </div>
              ) : waStatus.qrDataUrl ? (
                <div className="space-y-3 text-center">
                  <img
                    src={waStatus.qrDataUrl}
                    alt="WhatsApp Web QR Code"
                    className="mx-auto h-64 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xs"
                  />
                  <p className="text-xs font-medium text-slate-600">
                    Buka WhatsApp di HP → Titik Tiga / Pengaturan → Perangkat Tertaut → Tautkan
                    Perangkat
                  </p>
                </div>
              ) : waStatus.status === 'connecting' ? (
                <div className="space-y-3 py-10 text-center">
                  <Loader2 className="mx-auto h-10 w-10 animate-spin text-emerald-600" />
                  <p className="text-sm text-slate-600">Menyiapkan sesi & QR Code WhatsApp...</p>
                </div>
              ) : (
                <div className="space-y-3 py-10 text-center">
                  <WifiOff className="mx-auto h-10 w-10 text-slate-400" />
                  <p className="text-sm text-slate-600">Belum terhubung ke WhatsApp Web.</p>
                </div>
              )}
            </div>

            {waStatus.status !== 'connected' && waStatus.lastError && (
              <div
                className={`mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                  waStatus.status === 'connecting'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                <AlertTriangle
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    waStatus.status === 'connecting' ? 'text-amber-600' : 'text-rose-600'
                  }`}
                />
                <div className="space-y-1">
                  <p className="font-semibold">
                    {waStatus.status === 'connecting'
                      ? 'Menyambungkan Ulang WhatsApp Otomatis:'
                      : 'Status Diagnostik Koneksi:'}
                  </p>
                  <p className="leading-relaxed">{waStatus.lastError}</p>
                  <p
                    className={`text-[11px] ${
                      waStatus.status === 'connecting' ? 'text-amber-800' : 'text-rose-700'
                    }`}
                  >
                    {waStatus.status === 'connecting'
                      ? 'Sesi Anda tetap aman tersimpan. Tunggu beberapa detik atau klik "Tampilkan QR / Hubungkan" untuk menyambungkan sekarang.'
                      : 'Jika QR gagal muncul berulang kali, pastikan akses ke web.whatsapp.com tidak terblokir lalu klik "Reset Sesi & Buat QR Baru".'}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-3">
              {waStatus.status !== 'connected' ? (
                <>
                  <button
                    onClick={handleConnect}
                    disabled={loading}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    {waStatus.qrDataUrl ? 'Muat Ulang QR' : 'Tampilkan QR Code'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetSession}
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reset Sesi &amp; Buat QR Baru
                  </button>
                </>
              ) : (
                <button
                  onClick={handleLogout}
                  disabled={loading}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" />
                  Putuskan Tautan (Logout)
                </button>
              )}
            </div>

            <div className="mt-5 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Guardrails Keamanan Bawaan:</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>Hanya memproses chat pribadi (1-on-1), mengabaikan grup & status.</li>
                <li>Pesan beruntun dari customer digabungkan otomatis (debounce) sebelum dibalas.</li>
                <li>Gunakan tombol Master AI di sidebar kiri untuk pause darurat kapan saja.</li>
              </ul>
            </div>
          </div>

          {/* Simulator Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Smartphone className="h-5 w-5 text-indigo-600" />
                <div>
                  <h3 className="font-semibold text-slate-900">Simulator Pesan Customer</h3>
                  <p className="text-xs text-slate-500">
                    Uji langsung alur AI, RAG, Mixing Directive, Pelabelan Leads &amp; Tab Belum Direspon
                    tanpa scan HP dulu.
                  </p>
                </div>
              </div>
              <GuideHelpButton
                tab="whatsapp"
                topicId="whatsapp-simulator"
                compact
                label="Panduan Simulator"
              />
            </div>

            <form onSubmit={handleSimulate} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nomor HP Simulasi
                  </label>
                  <input
                    type="text"
                    value={simPhone}
                    onChange={(e) => setSimPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    placeholder="62812..."
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Customer
                  </label>
                  <input
                    type="text"
                    value={simName}
                    onChange={(e) => setSimName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    placeholder="Budi Santoso"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Isi Pesan Customer
                </label>
                <textarea
                  rows={4}
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  placeholder="Ketik pertanyaan produk, harga, atau keberatan..."
                />
              </div>

              {simFeedback && (
                <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                  {simFeedback}
                </div>
              )}

              <button
                type="submit"
                disabled={simLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {simLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MessageSquarePlus className="h-4 w-4" />
                )}
                Kirim Pesan Simulasi & Buka Inbox
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
