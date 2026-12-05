import { useState } from 'react';
import { Check, Shield, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';
import type { AnonymizedTurn, ChatMessage, ScenarioTag } from '../types';

interface SamplePickerModalProps {
  conversationJid: string;
  messages: ChatMessage[];
  onClose: () => void;
  onSaved: () => void;
}

export function SamplePickerModal({
  conversationJid,
  messages,
  onClose,
  onSaved,
}: SamplePickerModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    messages.slice(-8).map((m) => m.id),
  );
  const [extraTerms, setExtraTerms] = useState('');
  const [previewTurns, setPreviewTurns] = useState<AnonymizedTurn[] | null>(null);
  const [redactionInfo, setRedactionInfo] = useState<string>('');
  const [title, setTitle] = useState('Sample Closing & Tanya Harga');
  const [scenarioTag, setScenarioTag] = useState<ScenarioTag>('closing');
  const [supervisorNote, setSupervisorNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleGeneratePreview = async () => {
    if (!selectedIds.length) {
      setError('Pilih minimal 1 pesan terlebih dahulu.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const terms = extraTerms
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await api.anonymizePreview({
        conversationJid,
        messageIds: selectedIds,
        extraRedactTerms: terms,
      });
      setPreviewTurns(res.turns);
      setRedactionInfo(
        `${res.redactionCount} data sensitif disensor (nama: ${res.redactedSummary.names}, HP: ${res.redactedSummary.phones}, email: ${res.redactedSummary.emails}, rek: ${res.redactedSummary.accounts}, kustom: ${res.redactedSummary.custom})`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat preview anonim');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSample = async () => {
    if (!previewTurns || !previewTurns.length || !title.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await api.createSample({
        title: title.trim(),
        scenario_tag: scenarioTag,
        anonymized_turns: previewTurns,
        supervisor_note: supervisorNote.trim(),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan sample');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-emerald-600" />
            <div>
              <h3 className="font-bold text-slate-900">Ambil Sebagian Chat Anonim untuk Latih Agent</h3>
              <p className="text-xs text-slate-500">
                Nama asli customer, nomor HP, email, & rekening otomatis disensor dan tidak
                disimpan ke bank sample.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {!previewTurns ? (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    1. Centang pesan yang ingin diambil ({selectedIds.length} dipilih)
                  </span>
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(messages.map((m) => m.id))}
                      className="font-medium text-emerald-600 hover:underline"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="font-medium text-slate-500 hover:underline"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {messages.map((m) => {
                    const checked = selectedIds.includes(m.id);
                    const isCust = m.sender === 'customer';
                    return (
                      <label
                        key={m.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-2.5 text-xs transition ${
                          checked
                            ? 'border-emerald-400 bg-emerald-50/70'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleId(m.id)}
                          className="mt-0.5 h-4 w-4 accent-emerald-600"
                        />
                        <div className="min-w-0 flex-1">
                          <span
                            className={`font-bold ${
                              isCust ? 'text-slate-700' : 'text-emerald-700'
                            }`}
                          >
                            {isCust ? 'CUSTOMER' : 'CUSTOMER SERVICE'}
                          </span>
                          <p className="mt-0.5 whitespace-pre-wrap text-slate-800">{m.content}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  2. Kata Tambahan untuk Disensor (Opsional, pisahkan koma)
                </label>
                <input
                  type="text"
                  value={extraTerms}
                  onChange={(e) => setExtraTerms(e.target.value)}
                  placeholder="mis. PT Maju Jaya, Jalan Sudirman, Bandung"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                <span>
                  <strong>Anonimisasi Selesai:</strong> {redactionInfo}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewTurns(null)}
                  className="font-semibold underline"
                >
                  Ubah Pilihan Pesan
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Judul Sample
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kategori Skenario
                  </label>
                  <select
                    value={scenarioTag}
                    onChange={(e) => setScenarioTag(e.target.value as ScenarioTag)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="closing">Closing Penjualan</option>
                    <option value="pricing">Tanya Harga & Paket</option>
                    <option value="objection">Penanganan Keberatan</option>
                    <option value="greeting">Sapaan Awal</option>
                    <option value="followup">Follow Up</option>
                    <option value="general">Umum</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Preview Transkrip Anonim (Bisa diedit sebelum disimpan)
                </label>
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {previewTurns.map((turn, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <span
                        className={`mt-2 w-28 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-bold uppercase ${
                          turn.role === 'customer'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {turn.role === 'customer' ? 'CUSTOMER' : 'CUSTOMER SERVICE'}
                      </span>
                      <textarea
                        rows={2}
                        value={turn.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPreviewTurns((prev) =>
                            prev ? prev.map((t, i) => (i === idx ? { ...t, text: val } : t)) : prev,
                          );
                        }}
                        className="flex-1 rounded-lg border border-slate-200 bg-white p-2 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Catatan Pelatih (Kenapa jawaban ini bagus?)
                </label>
                <input
                  type="text"
                  value={supervisorNote}
                  onChange={(e) => setSupervisorNote(e.target.value)}
                  placeholder="mis. Cara memberi pilihan paket A/B bikin customer langsung closing"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            Batal
          </button>
          {!previewTurns ? (
            <button
              type="button"
              onClick={handleGeneratePreview}
              disabled={loading || !selectedIds.length}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {loading ? 'Memproses...' : 'Preview Anonimisasi'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveSample}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {loading ? 'Menyimpan...' : 'Simpan ke Bank Sample Latih'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
