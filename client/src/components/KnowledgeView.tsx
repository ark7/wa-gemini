import { useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import type { DocumentCategory, KbDocument, RagSourceRef } from '../types';
import { KnowledgeSourcesPanel } from './KnowledgeSourcesPanel';
import { GuideHelpButton } from './GuideHelpButton';

const SAMPLE_PLAYBOOK = `# Katalog Produk & Script Closing

## Paket Starter — Rp 299.000/bulan
- Cocok untuk UMKM pemula (hingga 1.000 chat/bulan)
- Gratis setup awal & template balasan closing

## Paket Pro Bisnis — Rp 599.000/bulan (Paling Laris)
- Unlimited chat & 5 admin supervisor
- Integrasi RAG dokumen PDF/Brosur + Auto-Labeling Leads
- Garansi 14 hari uang kembali

## Promo Bulan Ini
- Diskon 15% untuk pembayaran tahunan atau kode promo HARIINI15 (berlaku s/d akhir bulan).
- Pembayaran via Transfer BCA / QRIS, aktivasi instan maksimal 15 menit setelah bukti transfer dikirim.

## Script Penanganan Keberatan "Kemahalan"
- Validasi kebutuhan customer, jelaskan penghematan waktu admin & potensi kenaikan closing dari Paket Pro, lalu tawarkan mulai dari Paket Starter atau promo HARIINI15.`;

export function KnowledgeView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [category, setCategory] = useState<DocumentCategory>('product');
  const [uploading, setUploading] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Quick text form
  const [title, setTitle] = useState('');
  const [textCategory, setTextCategory] = useState<DocumentCategory>('closing_script');
  const [content, setContent] = useState('');

  // RAG Tester
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<RagSourceRef[]>([]);

  const loadDocs = async () => {
    const res = await api.listKnowledge();
    setDocs(res.documents);
  };

  useEffect(() => {
    loadDocs().catch(() => {});
  }, [refreshSignal]);

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setUploading(true);
    setMessage(null);
    try {
      const res = await api.uploadKnowledgeFiles(files, category);
      await loadDocs();
      setMessage(
        `Berhasil mengindeks ${res.documents.length} file.${
          res.errors.length ? ` Peringatan: ${res.errors.join('; ')}` : ''
        }`,
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal upload file');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateText = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || content.trim().length < 10) return;
    setUploading(true);
    setMessage(null);
    try {
      await api.createTextKnowledge({
        title: title.trim(),
        category: textCategory,
        fileType: 'md',
        content: content.trim(),
      });
      setTitle('');
      setContent('');
      await loadDocs();
      setMessage('Dokumen teks RAG berhasil ditambahkan & diindeks.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menyimpan dokumen');
    } finally {
      setUploading(false);
    }
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await api.searchKnowledge(query.trim(), 5);
      setResults(res.results);
    } finally {
      setSearching(false);
    }
  };

  const handleReindex = async () => {
    setReindexing(true);
    setMessage(null);
    try {
      const res = await api.reindexKnowledge();
      await loadDocs();
      setMessage(`Re-index selesai: ${res.documents} dokumen, ${res.chunksEmbedded} chunk ter-embed.`);
    } finally {
      setReindexing(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteKnowledge(id);
    await loadDocs();
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Knowledge Base RAG (Sales & Closing)</h2>
            <p className="text-sm text-slate-500">
              Upload brosur produk, daftar harga, FAQ, atau script closing (PDF, TXT, MD) sebagai
              sumber fakta akurat saat AI membalas customer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton
              tab="knowledge"
              topicId="knowledge-upload"
              label="Panduan Knowledge RAG"
            />
            <button
              onClick={handleReindex}
              disabled={reindexing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {reindexing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Re-index Embeddings
            </button>
          </div>
        </div>

        {message && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Upload File Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2">
              <Upload className="h-5 w-5 text-emerald-600" />
              <h3 className="font-semibold text-slate-900">Upload File PDF / TXT / Markdown</h3>
            </div>
            <div className="mb-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Kategori Data</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="product">Katalog Produk & Harga</option>
                <option value="promo">Promo & Diskon</option>
                <option value="closing_script">Script Closing & Keberatan</option>
                <option value="faq">FAQ Customer</option>
                <option value="sop">SOP Layanan</option>
                <option value="other">Lainnya</option>
              </select>
            </div>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center transition hover:border-emerald-400 hover:bg-emerald-50/40">
              {uploading ? (
                <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
              ) : (
                <Upload className="h-8 w-8 text-slate-400" />
              )}
              <span className="mt-2 text-sm font-semibold text-slate-700">
                Klik untuk pilih file (.pdf, .txt, .md)
              </span>
              <span className="mt-1 text-xs text-slate-500">Maksimal 15 MB per file</span>
              <input
                type="file"
                multiple
                accept=".pdf,.txt,.md"
                onChange={(e) => handleFileUpload(e.target.files)}
                className="hidden"
              />
            </label>
          </div>

          {/* Quick Text/Markdown Input */}
          <form
            onSubmit={handleCreateText}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-emerald-600" />
                <h3 className="font-semibold text-slate-900">Tambah Catatan / Playbook Cepat</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTitle('Playbook Harga & Promo Paket');
                  setContent(SAMPLE_PLAYBOOK);
                }}
                className="text-xs font-medium text-indigo-600 hover:underline"
              >
                Isi Contoh Data Closing
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Judul Dokumen (mis. Daftar Harga)"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
                <select
                  value={textCategory}
                  onChange={(e) => setTextCategory(e.target.value as DocumentCategory)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="closing_script">Script Closing</option>
                  <option value="product">Katalog Produk</option>
                  <option value="promo">Promo</option>
                  <option value="faq">FAQ</option>
                  <option value="sop">SOP</option>
                </select>
              </div>
              <textarea
                rows={5}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Tulis info harga, spesifikasi, promo, atau teknik jawab keberatan..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={uploading}
                className="w-full rounded-xl bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Simpan & Indeks ke RAG
              </button>
            </div>
          </form>
        </div>

        {/* External Sources (URL / API / Webhook) */}
        <KnowledgeSourcesPanel
          refreshSignal={refreshSignal}
          onDocumentsChanged={loadDocs}
          onNotice={(text) => setMessage(text)}
        />

        {/* RAG Tester */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Search className="h-5 w-5 text-indigo-600" />
              <h3 className="font-semibold text-slate-900">Uji Pencarian RAG (Retrieval Tester)</h3>
            </div>
            <GuideHelpButton
              tab="knowledge"
              topicId="knowledge-rag-test"
              compact
              label="Panduan Uji RAG"
            />
          </div>
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Coba ketik pertanyaan customer, mis: berapa harga paket pro dan ada diskon?"
              className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              {searching ? 'Mencari...' : 'Uji RAG'}
            </button>
          </form>

          {results.length > 0 && (
            <div className="mt-4 space-y-2.5">
              {results.map((r) => (
                <div key={r.chunkId} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {r.documentTitle} ({r.category})
                    </span>
                    <span className="rounded-md bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-700">
                      Skor: {r.score} · {r.matchType}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{r.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Document List */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-slate-600" />
            <h3 className="font-semibold text-slate-900">Dokumen Terindeks ({docs.length})</h3>
          </div>
          {docs.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
              Belum ada dokumen. Upload PDF/TXT/MD atau klik "Isi Contoh Data Closing" di atas.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {docs.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-emerald-600" />
                      <span className="truncate font-semibold text-slate-900">{doc.title}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium uppercase text-slate-600">
                        {doc.file_type}
                      </span>
                      <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        {doc.category}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {doc.chunk_count} chunk · Status: {doc.status}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDelete(doc.id)}
                    className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Hapus Dokumen"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
