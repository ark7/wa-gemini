import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ImagePlus,
  Loader2,
  Search,
  Smile,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { CustomMemeItem } from '../types';

interface EmojiEntry {
  char: string;
  keywords: string;
  category: 'cs' | 'faces' | 'gestures' | 'business';
}

const EMOJI_CATALOG: EmojiEntry[] = [
  // Sering dipakai CS
  { char: '🙏', keywords: 'terima kasih maaf tolong salam hormat', category: 'cs' },
  { char: '😊', keywords: 'senyum ramah halo kak bahagia', category: 'cs' },
  { char: '👋', keywords: 'halo hai sapa dadah welcome', category: 'cs' },
  { char: '👍', keywords: 'oke sip bagus setuju mantap', category: 'cs' },
  { char: '🔥', keywords: 'promo hot laris semangat diskon', category: 'cs' },
  { char: '🎉', keywords: 'selamat promo spesial berhasil deal', category: 'cs' },
  { char: '✅', keywords: 'centang ready tersedia beres selesai', category: 'cs' },
  { char: '📦', keywords: 'paket kirim barang pesanan resi', category: 'cs' },
  { char: '🚚', keywords: 'ongkir pengiriman kurir ekspedisi kirim', category: 'cs' },
  { char: '💳', keywords: 'bayar transfer rekening qris kartu', category: 'cs' },
  { char: '💰', keywords: 'harga uang diskon hemat hemat', category: 'cs' },
  { char: '🤝', keywords: 'deal sepakat closing kerjasama', category: 'cs' },
  { char: '⭐', keywords: 'bintang review rating rekomendasi', category: 'cs' },
  { char: '❤️', keywords: 'hati cinta suka sayang terima kasih', category: 'cs' },
  { char: '🎁', keywords: 'hadiah bonus kado gratis', category: 'cs' },
  { char: '💯', keywords: 'seratus persen mantap asli ori', category: 'cs' },
  { char: '🏷️', keywords: 'label harga tag promo voucher', category: 'cs' },
  { char: '🧾', keywords: 'nota invoice struk bukti transfer', category: 'cs' },
  // Ekspresi
  { char: '😀', keywords: 'senyum senang gembira', category: 'faces' },
  { char: '😄', keywords: 'tawa senang ceria', category: 'faces' },
  { char: '😁', keywords: 'nyengir senang ramah', category: 'faces' },
  { char: '😅', keywords: 'keringat ketawa maaf kikuk', category: 'faces' },
  { char: '😂', keywords: 'ngakak lucu ketawa', category: 'faces' },
  { char: '🤣', keywords: 'ngakak ketawa guling', category: 'faces' },
  { char: '😇', keywords: 'baik tulus malaikat', category: 'faces' },
  { char: '😉', keywords: 'kedip santai', category: 'faces' },
  { char: '😍', keywords: 'suka banget cinta keren', category: 'faces' },
  { char: '🥰', keywords: 'hangat suka senang', category: 'faces' },
  { char: '🤩', keywords: 'wow keren banget bintang', category: 'faces' },
  { char: '🥳', keywords: 'pesta selamat promo', category: 'faces' },
  { char: '😎', keywords: 'keren mantap santai', category: 'faces' },
  { char: '🤔', keywords: 'pikir cek tanya bingung', category: 'faces' },
  { char: '🫡', keywords: 'siap laksanakan hormat', category: 'faces' },
  { char: '🙇', keywords: 'maaf membungkuk hormat', category: 'faces' },
  { char: '😔', keywords: 'sedih maaf menyesal', category: 'faces' },
  { char: '😢', keywords: 'sedih nangis maaf', category: 'faces' },
  // Gestur
  { char: '👌', keywords: 'oke siap mantap pas', category: 'gestures' },
  { char: '✌️', keywords: 'peace damai dua', category: 'gestures' },
  { char: '👏', keywords: 'tepuk tangan keren bagus', category: 'gestures' },
  { char: '🙌', keywords: 'hore semangat sukses', category: 'gestures' },
  { char: '🫶', keywords: 'hati sayang terima kasih', category: 'gestures' },
  { char: '💪', keywords: 'semangat kuat pasti bisa', category: 'gestures' },
  { char: '👉', keywords: 'kanan tunjuk klik link', category: 'gestures' },
  { char: '👇', keywords: 'bawah tunjuk detail', category: 'gestures' },
  { char: '👆', keywords: 'atas tunjuk lihat', category: 'gestures' },
  { char: '🤞', keywords: 'semoga beruntung', category: 'gestures' },
  // Bisnis & Belanja
  { char: '🛒', keywords: 'keranjang belanja order checkout', category: 'business' },
  { char: '🛍️', keywords: 'belanja tas produk', category: 'business' },
  { char: '📞', keywords: 'telepon hubungi cs', category: 'business' },
  { char: '💬', keywords: 'chat pesan balas diskusi', category: 'business' },
  { char: '📍', keywords: 'lokasi alamat toko peta', category: 'business' },
  { char: '⏰', keywords: 'jam waktu operasional buka tutup', category: 'business' },
  { char: '📅', keywords: 'tanggal jadwal kalender booking', category: 'business' },
  { char: '📄', keywords: 'dokumen katalog brosur pdf', category: 'business' },
  { char: '📊', keywords: 'tabel harga sheet daftar', category: 'business' },
  { char: '⚡', keywords: 'cepat kilat instan flash sale', category: 'business' },
  { char: '🛡️', keywords: 'garansi aman terpercaya ori', category: 'business' },
  { char: '🔔', keywords: 'pengingat info notifikasi', category: 'business' },
];

interface BuiltInMeme {
  id: string;
  fileName: string;
  emoji: string;
  topText: string;
  bottomText: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
}

const BUILTIN_MEMES: BuiltInMeme[] = [
  {
    id: 'thanks',
    fileName: 'meme-terima-kasih.png',
    emoji: '🙏',
    topText: 'TERIMA KASIH KAK!',
    bottomText: 'Ditunggu order berikutnya ya 😊',
    bgFrom: '#059669',
    bgTo: '#0d9488',
    accent: '#fef08a',
  },
  {
    id: 'process',
    fileName: 'meme-siap-diproses.png',
    emoji: '📦',
    topText: 'SIAP DIPROSES!',
    bottomText: 'Pesanan Kakak langsung kami kemas',
    bgFrom: '#2563eb',
    bgTo: '#4f46e5',
    accent: '#bfdbfe',
  },
  {
    id: 'promo',
    fileName: 'meme-promo-hari-ini.png',
    emoji: '🔥',
    topText: 'PROMO HARI INI!',
    bottomText: 'Jangan sampai kehabisan ya Kak',
    bgFrom: '#ea580c',
    bgTo: '#dc2626',
    accent: '#fef08a',
  },
  {
    id: 'checking',
    fileName: 'meme-dicek-dulu.png',
    emoji: '🔍',
    topText: 'WAIT YA KAK!',
    bottomText: 'Lagi dicek dulu stok & detailnya',
    bgFrom: '#7c3aed',
    bgTo: '#6366f1',
    accent: '#ddd6fe',
  },
  {
    id: 'deal',
    fileName: 'meme-deal-closing.png',
    emoji: '🤝',
    topText: 'DEAL & CLOSING!',
    bottomText: 'Terima kasih sudah percaya kami',
    bgFrom: '#047857',
    bgTo: '#16a34a',
    accent: '#bbf7d0',
  },
  {
    id: 'free-ongkir',
    fileName: 'meme-gratis-ongkir.png',
    emoji: '🚚',
    topText: 'GRATIS ONGKIR!',
    bottomText: 'Yuk checkout sekarang Kak 🎉',
    bgFrom: '#0284c7',
    bgTo: '#0891b2',
    accent: '#fef08a',
  },
  {
    id: 'ready',
    fileName: 'meme-stok-ready.png',
    emoji: '✅',
    topText: 'STOK READY!',
    bottomText: 'Siap kirim hari ini juga',
    bgFrom: '#15803d',
    bgTo: '#059669',
    accent: '#dcfce7',
  },
  {
    id: 'sorry',
    fileName: 'meme-mohon-maaf.png',
    emoji: '🙇',
    topText: 'MOHON MAAF KAK',
    bottomText: 'Segera kami bantu sampai beres',
    bgFrom: '#475569',
    bgTo: '#1e293b',
    accent: '#fde68a',
  },
];

async function renderBuiltInMemeToFile(meme: BuiltInMeme): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pembuatan gambar meme.');
  }

  // Rounded gradient background
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, meme.bgFrom);
  grad.addColorStop(1, meme.bgTo);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle decorative border
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 476, 476);

  // Big Emoji
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '148px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillText(meme.emoji, 256, 178);

  // Top Headline
  ctx.fillStyle = meme.accent;
  ctx.font = '800 40px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(meme.topText, 256, 320, 440);

  // Subtitle
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 25px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(meme.bottomText, 256, 388, 440);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('Gagal merender gambar meme.');
  }
  return new File([blob], meme.fileName, { type: 'image/png' });
}

interface EmojiMemePickerProps {
  onSelectEmoji: (emoji: string) => void;
  onSelectMemeUpload: (file: File) => void;
  onSelectLocalMeme: (meme: CustomMemeItem) => void;
  onClose: () => void;
}

export function EmojiMemePicker({
  onSelectEmoji,
  onSelectMemeUpload,
  onSelectLocalMeme,
  onClose,
}: EmojiMemePickerProps) {
  const [tab, setTab] = useState<'emoji' | 'meme'>('emoji');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [emojiCategory, setEmojiCategory] = useState<'all' | 'cs' | 'faces' | 'gestures' | 'business'>('cs');
  const [customMemes, setCustomMemes] = useState<CustomMemeItem[]>([]);
  const [loadingMemes, setLoadingMemes] = useState(false);
  const [uploadingMeme, setUploadingMeme] = useState(false);
  const [renderingId, setRenderingId] = useState<string | null>(null);
  const [memeError, setMemeError] = useState<string | null>(null);
  const memeInputRef = useRef<HTMLInputElement | null>(null);

  const loadCustomMemes = async () => {
    setLoadingMemes(true);
    try {
      const res = await api.listCustomMemes();
      setCustomMemes(res.memes || []);
    } catch {
      // ignore initial load error
    } finally {
      setLoadingMemes(false);
    }
  };

  useEffect(() => {
    if (tab === 'meme') {
      void loadCustomMemes();
    }
  }, [tab]);

  const filteredEmojis = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    return EMOJI_CATALOG.filter((e) => {
      if (q) {
        return e.char.includes(q) || e.keywords.toLowerCase().includes(q);
      }
      return emojiCategory === 'all' ? true : e.category === emojiCategory;
    });
  }, [emojiSearch, emojiCategory]);

  const handleUploadCustomMeme = async (file: File | null) => {
    if (!file) return;
    setUploadingMeme(true);
    setMemeError(null);
    try {
      await api.uploadCustomMeme(file);
      await loadCustomMemes();
    } catch (err) {
      setMemeError(err instanceof Error ? err.message : 'Gagal mengunggah meme/stiker');
    } finally {
      setUploadingMeme(false);
    }
  };

  const handleDeleteCustomMeme = async (id: string) => {
    try {
      await api.deleteCustomMeme(id);
      setCustomMemes((prev) => prev.filter((m) => m.id !== id));
    } catch {
      // ignore delete error
    }
  };

  return (
    <div className="absolute bottom-full left-0 z-30 mb-2 flex w-80 max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-96">
      {/* Header Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-2.5 py-2">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('emoji')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1 transition ${
              tab === 'emoji' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Smile className="h-3.5 w-3.5" />
            Emoji / Icon
          </button>
          <button
            type="button"
            onClick={() => setTab('meme')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1 transition ${
              tab === 'meme' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Meme &amp; Stiker
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
          title="Tutup"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {tab === 'emoji' ? (
        <div className="flex flex-col p-2.5">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={emojiSearch}
              onChange={(e) => setEmojiSearch(e.target.value)}
              placeholder="Cari icon (mis. terima kasih, promo, kirim)..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {!emojiSearch.trim() && (
            <div className="mb-2 flex flex-wrap gap-1 text-[10px] font-semibold">
              {[
                { id: 'cs', label: 'Favorit CS' },
                { id: 'faces', label: 'Ekspresi' },
                { id: 'gestures', label: 'Gestur' },
                { id: 'business', label: 'Bisnis' },
                { id: 'all', label: 'Semua' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setEmojiCategory(cat.id as typeof emojiCategory)}
                  className={`rounded-full px-2 py-0.5 transition ${
                    emojiCategory === cat.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto p-0.5">
            {filteredEmojis.length === 0 ? (
              <p className="col-span-8 py-6 text-center text-xs text-slate-400">
                Tidak ada emoji yang cocok.
              </p>
            ) : (
              filteredEmojis.map((entry) => (
                <button
                  key={`${entry.category}-${entry.char}`}
                  type="button"
                  onClick={() => onSelectEmoji(entry.char)}
                  title={entry.keywords}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-xl transition hover:scale-110 hover:bg-emerald-50"
                >
                  {entry.char}
                </button>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="max-h-80 space-y-3 overflow-y-auto p-3 text-xs">
          {memeError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              {memeError}
            </div>
          )}

          {/* Upload Custom Meme */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Meme / Stiker Kustom Tim ({customMemes.length})
            </span>
            <input
              ref={memeInputRef}
              type="file"
              accept="image/*,.webp,.gif,.png,.jpg,.jpeg"
              className="hidden"
              onChange={(e) => {
                void handleUploadCustomMeme(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploadingMeme}
              onClick={() => memeInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
            >
              {uploadingMeme ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ImagePlus className="h-3 w-3" />
              )}
              Tambah Meme
            </button>
          </div>

          {loadingMemes ? (
            <div className="flex items-center justify-center py-3 text-[11px] text-slate-400">
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Memuat koleksi meme...
            </div>
          ) : customMemes.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {customMemes.map((meme) => (
                <div
                  key={meme.id}
                  className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectLocalMeme(meme);
                      onClose();
                    }}
                    title={`Klik untuk lampirkan "${meme.name}" ke chat`}
                    className="block w-full"
                  >
                    <img
                      src={`/api/local-files/media?path=${encodeURIComponent(meme.path)}`}
                      alt={meme.name}
                      className="h-20 w-full object-cover transition group-hover:scale-105"
                    />
                    <p className="truncate px-1.5 py-1 text-[10px] font-medium text-slate-700">
                      {meme.name}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteCustomMeme(meme.id);
                    }}
                    title="Hapus meme ini"
                    className="absolute top-1 right-1 rounded-md bg-slate-900/70 p-1 text-white opacity-0 transition group-hover:opacity-100 hover:bg-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-2.5 text-center text-[11px] text-slate-500">
              Belum ada meme kustom. Klik <strong>Tambah Meme</strong> untuk menyimpan gambar/GIF/stiker favorit tim CS.
            </p>
          )}

          {/* Built-in Ready-to-Send CS Stickers/Memes */}
          <div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Stiker / Meme CS Siap Kirim (1-Klik)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {BUILTIN_MEMES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={renderingId !== null}
                  onClick={async () => {
                    setRenderingId(m.id);
                    setMemeError(null);
                    try {
                      const file = await renderBuiltInMemeToFile(m);
                      onSelectMemeUpload(file);
                      onClose();
                    } catch (err) {
                      setMemeError(err instanceof Error ? err.message : 'Gagal menyiapkan meme');
                    } finally {
                      setRenderingId(null);
                    }
                  }}
                  style={{
                    background: `linear-gradient(135deg, ${m.bgFrom}, ${m.bgTo})`,
                  }}
                  className="flex flex-col items-center justify-center rounded-xl p-2.5 text-center text-white shadow-xs transition hover:scale-[1.02] hover:shadow-md disabled:opacity-60"
                >
                  <span className="text-2xl">{m.emoji}</span>
                  <span className="mt-1 text-[11px] font-extrabold tracking-tight">
                    {renderingId === m.id ? 'Menyiapkan...' : m.topText}
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-[9px] text-white/90">
                    {m.bottomText}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
