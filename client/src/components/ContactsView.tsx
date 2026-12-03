import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookUser,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatIndonesianPhone, normalizeIndonesianWaNumber } from '../lib/phone';
import type { SavedContact, WhatsAppStatus } from '../types';
import { GuideHelpButton } from './GuideHelpButton';

interface ContactsViewProps {
  onOpenChat: (jid: string) => void;
  refreshSignal: number;
  waStatus: WhatsAppStatus;
}

export function ContactsView({ onOpenChat, refreshSignal, waStatus }: ContactsViewProps) {
  const [contacts, setContacts] = useState<SavedContact[]>([]);
  const [stats, setStats] = useState({ total: 0, synced: 0, pending: 0 });
  const [q, setQ] = useState('');
  const [syncFilter, setSyncFilter] = useState<'all' | 'synced' | 'pending'>('all');
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);

  const [editingJid, setEditingJid] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [saveOnPhone, setSaveOnPhone] = useState(true);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listContacts({ q, sync: syncFilter });
      setContacts(res.contacts);
      setStats(res.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar kontak');
    } finally {
      setLoading(false);
    }
  }, [q, syncFilter]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts, refreshSignal]);

  const resetForm = () => {
    setEditingJid(null);
    setFullName('');
    setPhone('');
    setFirstName('');
    setCompany('');
    setEmail('');
    setNotes('');
    setSaveOnPhone(true);
  };

  const startEdit = (c: SavedContact) => {
    setEditingJid(c.jid);
    setFullName(c.full_name);
    setPhone(c.phone);
    setFirstName(c.first_name || '');
    setCompany(c.company || '');
    setEmail(c.email || '');
    setNotes(c.notes || '');
    setSaveOnPhone(c.save_on_phone !== 0);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        full_name: fullName.trim(),
        phone: phone.trim(),
        first_name: firstName.trim() || undefined,
        company: company.trim() || undefined,
        email: email.trim() || undefined,
        notes: notes.trim() || undefined,
        save_on_phone: saveOnPhone,
      };
      const res = editingJid
        ? await api.updateContact(editingJid, payload)
        : await api.saveContact(payload);

      setNotice(
        res.waSync.synced
          ? `Kontak "${res.contact.full_name}" tersimpan dan langsung tersinkron ke WhatsApp.`
          : `Kontak "${res.contact.full_name}" tersimpan lokal (${res.waSync.error || 'menunggu koneksi WhatsApp untuk sync'}).`,
      );
      resetForm();
      await loadContacts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kontak');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncPending = async () => {
    setSyncingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncPendingContacts();
      setStats(res.stats);
      setNotice(
        `Sinkronisasi selesai: ${res.synced} kontak berhasil disinkronkan ke WhatsApp${
          res.failed > 0 ? `, ${res.failed} masih pending` : ''
        }.`,
      );
      await loadContacts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyinkronkan kontak');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleOpenChat = async (jid: string) => {
    try {
      await api.openContactChat(jid);
      onOpenChat(jid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka chat');
    }
  };

  const handleDelete = async (contact: SavedContact) => {
    if (
      !window.confirm(
        `Hapus kontak "${contact.full_name}" (${formatIndonesianPhone(contact.phone, contact.jid)})?`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await api.deleteContact(contact.jid, true);
      if (editingJid === contact.jid) resetForm();
      await loadContacts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus kontak');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs">
              <BookUser className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Kontak WhatsApp</h2>
              <p className="text-sm text-slate-500">
                Simpan kontak baru agar otomatis tersinkron ke buku alamat WhatsApp Anda.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton
              tab="contacts"
              topicId="contacts-sync-62"
              label="Panduan Kontak & +62"
            />
            <button
              type="button"
              onClick={() => void handleSyncPending()}
              disabled={syncingAll || waStatus.status !== 'connected'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
            >
              {syncingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Sinkronkan Pending ({stats.pending})
            </button>
            <a
              href="/api/contacts/export.vcf"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Export .vcf
            </a>
          </div>
        </div>

        {/* Privacy Firewall Banner */}
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
            <div>
              <p className="font-bold">Isolasi Privasi Aktif: Kontak Terpisah dari Learning LLM AI</p>
              <p className="mt-0.5 text-indigo-800">
                Data kontak yang disimpan di sini disinkronkan 2 arah dengan WhatsApp (via{' '}
                <code>addOrEditContact</code>), namun <strong>tidak pernah</strong> dimasukkan ke RAG
                Knowledge Base, prompt balasan AI, maupun data latih Persona AI. Nama, nomor HP,
                perusahaan, dan email kontak otomatis disensor sebelum masuk ke trainer.
              </p>
            </div>
          </div>
          <GuideHelpButton
            tab="contacts"
            topicId="contacts-privacy"
            compact
            label="Panduan Privasi"
          />
        </div>

        {(notice || error) && (
          <div className="space-y-2">
            {notice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
                {notice}
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Add / Edit Form */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-1"
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Plus className="h-4 w-4 text-emerald-600" />
                {editingJid ? 'Edit Kontak WhatsApp' : 'Tambah Kontak Baru'}
              </h3>
              {editingJid && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                >
                  <X className="h-3.5 w-3.5" /> Batal
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Lengkap *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="mis. Budi Santoso - PT Maju"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nomor WhatsApp *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingJid)}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890 atau 6281234567890"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              {phone.trim() && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Format WA Indonesia:{' '}
                  <span className="font-semibold text-emerald-700">
                    {formatIndonesianPhone(phone)}
                  </span>{' '}
                  (disimpan sebagai <code>{normalizeIndonesianWaNumber(phone) || '-'}</code>)
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Panggilan
                </label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Budi"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Perusahaan
                </label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="PT Maju Jaya"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="budi@perusahaan.co.id"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Catatan Sales (Internal)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan internal sales..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={saveOnPhone}
                onChange={(e) => setSaveOnPhone(e.target.checked)}
                className="accent-emerald-600"
              />
              Simpan ke buku alamat HP utama WhatsApp
            </label>

            <button
              type="submit"
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {editingJid ? 'Simpan Perubahan & Sync WA' : 'Simpan sebagai Kontak WhatsApp'}
            </button>
          </form>

          {/* Contacts List */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {(
                  [
                    { id: 'all', label: `Semua (${stats.total})` },
                    { id: 'synced', label: `Tersinkron WA (${stats.synced})` },
                    { id: 'pending', label: `Pending (${stats.pending})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSyncFilter(item.id)}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      syncFilter === item.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Cari nama, nomor, perusahaan..."
                  className="w-full rounded-xl border border-slate-200 py-1.5 pr-3 pl-8 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-12 text-xs text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Memuat kontak...
              </div>
            ) : contacts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-xs text-slate-400">
                Belum ada kontak tersimpan. Tambahkan kontak baru di form sebelah kiri atau dari
                header Inbox Chat.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-x-auto">
                {contacts.map((c) => (
                  <div
                    key={c.jid}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900">{c.full_name}</p>
                        {c.wa_synced === 1 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Synced WA
                          </span>
                        ) : (
                          <span
                            title={c.wa_sync_error || 'Menunggu koneksi WhatsApp'}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700"
                          >
                            <Clock className="h-3 w-3" /> Pending Sync
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {c.source === 'wa_sync' ? 'Dari WA' : 'Manual CS'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {formatIndonesianPhone(c.phone, c.jid)}
                        {c.company ? ` · ${c.company}` : ''}
                        {c.email ? ` · ${c.email}` : ''}
                      </p>
                      {c.notes && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">{c.notes}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleOpenChat(c.jid)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(c)}
                        title="Edit kontak"
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(c)}
                        title="Hapus kontak"
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
