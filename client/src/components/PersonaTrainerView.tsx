import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Loader2,
  MessageSquarePlus,
  Plus,
  Send,
  Shield,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AnonymizedTurn, Persona, ScenarioTag, TrainingSample } from '../types';
import { GuideHelpButton } from './GuideHelpButton';

export function PersonaTrainerView() {
  const [subTab, setSubTab] = useState<'personas' | 'train' | 'samples'>('personas');
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [samples, setSamples] = useState<TrainingSample[]>([]);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Train state
  const [newPersonaName, setNewPersonaName] = useState('');
  const [newPersonaDesc, setNewPersonaDesc] = useState('');
  const [newPersonaEmoji, setNewPersonaEmoji] = useState('🎯');
  const [selectedSampleIds, setSelectedSampleIds] = useState<string[]>([]);
  const [training, setTraining] = useState(false);

  // Sandbox tester
  const [testInput, setTestInput] = useState('Kak, ini harganya mahal banget ya, ada diskon?');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    reply: string;
    fewShotSamples: Array<{ id: string; title: string; scenario_tag: string }>;
    ragSources: Array<{ documentTitle: string; score: number }>;
  } | null>(null);

  // Prompt edit
  const [editedPrompt, setEditedPrompt] = useState('');

  // Manual raw chat paste import
  const [rawPaste, setRawPaste] = useState(
    'Budi: Halo kak, paket pro harganya berapa ya?\nAdmin: Halo Kak! Paket Pro kami Rp 599rb/bln ya, sudah unlimited chat dan dapat garansi 14 hari. Mau dibantu cek kebutuhannya Kak?\nBudi: Masih agak mahal sih kak\nAdmin: Paham banget Kak 😊 Kalau mau coba dulu ada Paket Starter Rp 299rb atau pakai kode HARIINI15 untuk hemat 15%. Lebih nyaman mulai yang mana Kak?',
  );
  const [rawTitle, setRawTitle] = useState('Contoh Closing & Keberatan Harga');
  const [rawScenario, setRawScenario] = useState<ScenarioTag>('objection');
  const [rawPreview, setRawPreview] = useState<AnonymizedTurn[] | null>(null);
  const [rawNote, setRawNote] = useState('');

  const loadAll = async () => {
    const [pRes, sRes] = await Promise.all([api.listPersonas(), api.listSamples()]);
    setPersonas(pRes.personas);
    setSamples(sRes.samples);
    if (!selectedPersonaId && pRes.personas.length > 0) {
      setSelectedPersonaId(pRes.personas[0].id);
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const activePersona = personas.find((p) => p.id === selectedPersonaId) || personas[0] || null;

  useEffect(() => {
    if (activePersona) {
      setEditedPrompt(activePersona.compiled_system_prompt || '');
      if (activePersona.sample_ids?.length) {
        setSelectedSampleIds(activePersona.sample_ids);
      }
    }
  }, [activePersona?.id, activePersona?.compiled_system_prompt]);

  const handleSetDefault = async (id: string) => {
    await api.setDefaultPersona(id);
    await loadAll();
    setFeedback('Persona default global berhasil diperbarui.');
  };

  const handleSavePrompt = async () => {
    if (!activePersona) return;
    await api.updatePersona(activePersona.id, { compiled_system_prompt: editedPrompt });
    await loadAll();
    setFeedback('System prompt persona berhasil disimpan.');
  };

  const handleDeletePersona = async (id: string) => {
    await api.deletePersona(id);
    setSelectedPersonaId('');
    await loadAll();
  };

  const handleTestPersona = async (e: FormEvent) => {
    e.preventDefault();
    if (!activePersona || !testInput.trim()) return;
    setTesting(true);
    try {
      const res = await api.testPersona(activePersona.id, { message: testInput.trim() });
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleCreateAndTrain = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSampleIds.length) {
      setFeedback('Pilih minimal 1 sample chat anonim terlebih dahulu.');
      return;
    }
    setTraining(true);
    setFeedback(null);
    try {
      let targetId = selectedPersonaId;
      if (newPersonaName.trim()) {
        const created = await api.createPersona({
          name: newPersonaName.trim(),
          description: newPersonaDesc.trim(),
          avatar_emoji: newPersonaEmoji || '🤖',
        });
        targetId = created.persona.id;
        setNewPersonaName('');
        setNewPersonaDesc('');
      }
      if (!targetId) throw new Error('Pilih persona atau buat nama persona baru.');

      const trained = await api.trainPersona(targetId, selectedSampleIds);
      await loadAll();
      setSelectedPersonaId(trained.persona.id);
      setSubTab('personas');
      setFeedback(
        `Persona "${trained.persona.name}" (v${trained.persona.version}) berhasil dilatih dari ${trained.persona.sample_count} sample anonim!`,
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal melatih persona');
    } finally {
      setTraining(false);
    }
  };

  const handlePreviewRaw = async () => {
    const res = await api.anonymizePreview({ rawText: rawPaste });
    setRawPreview(res.turns);
  };

  const handleSaveRawSample = async () => {
    if (!rawPreview?.length || !rawTitle.trim()) return;
    await api.createSample({
      title: rawTitle.trim(),
      scenario_tag: rawScenario,
      anonymized_turns: rawPreview,
      supervisor_note: rawNote.trim(),
    });
    setRawPreview(null);
    setRawNote('');
    await loadAll();
    setFeedback('Sample chat anonim berhasil ditambahkan ke Bank Sample!');
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Latih Agent & Manajemen Persona</h2>
            <p className="text-sm text-slate-500">
              Ambil sebagian chat tanpa nama pengguna asli, latih gaya komunikasi agent dari contoh
              tersebut, lalu simpan sebagai Persona yang siap pakai & diuji.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton tab="trainer" label="Panduan Persona" />
            <div className="flex rounded-xl bg-slate-200/70 p-1 text-xs font-semibold">
              <button
                onClick={() => setSubTab('personas')}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  subTab === 'personas' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Daftar Persona ({personas.length})
              </button>
              <button
                onClick={() => setSubTab('train')}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  subTab === 'train' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Latih Model Persona
              </button>
              <button
                onClick={() => setSubTab('samples')}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  subTab === 'samples' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Bank Sample Anonim ({samples.length})
              </button>
            </div>
          </div>
        </div>

        {feedback && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </div>
        )}

        {/* TAB 1: PERSONAS */}
        {subTab === 'personas' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-3">
              {personas.map((p) => {
                const selected = activePersona?.id === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPersonaId(p.id)}
                    className={`cursor-pointer rounded-2xl border p-4 transition ${
                      selected
                        ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-200'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-2xl">{p.avatar_emoji}</span>
                        <div>
                          <h4 className="font-bold text-slate-900">{p.name}</h4>
                          <p className="text-xs text-slate-500">
                            v{p.version} · {p.sample_count} sample · {p.status}
                          </p>
                        </div>
                      </div>
                      {p.is_default === 1 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          <Star className="h-3 w-3" />
                          Default
                        </span>
                      )}
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600">{p.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {p.is_default !== 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSetDefault(p.id);
                          }}
                          className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                        >
                          Jadikan Default
                        </button>
                      )}
                      <a
                        href={`/api/personas/${p.id}/export.jsonl`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3 w-3" />
                        JSONL
                      </a>
                      {personas.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeletePersona(p.id);
                          }}
                          className="ml-auto rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <button
                onClick={() => setSubTab('train')}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 py-4 text-xs font-semibold text-slate-600 hover:border-emerald-400 hover:text-emerald-700"
              >
                <Plus className="h-4 w-4" />
                Buat & Latih Persona Baru
              </button>
            </div>

            {activePersona && (
              <div className="space-y-5 lg:col-span-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900">
                      {activePersona.avatar_emoji} Profil Gaya Hasil Latih — {activePersona.name}
                    </h3>
                    <div className="flex items-center gap-2">
                      <GuideHelpButton
                        tab="trainer"
                        topicId="trainer-persona"
                        compact
                        label="Panduan Edit"
                      />
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        Versi v{activePersona.version}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">Tone & Kepribadian:</span>
                      <p className="mt-1 text-slate-600">{activePersona.style_profile.tone || '-'}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">Gaya Sapaan:</span>
                      <p className="mt-1 text-slate-600">
                        {activePersona.style_profile.greetingStyle || '-'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">Pola Closing:</span>
                      <p className="mt-1 text-slate-600">
                        {activePersona.style_profile.closingStyle || '-'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <span className="font-semibold text-slate-700">Penanganan Keberatan:</span>
                      <p className="mt-1 text-slate-600">
                        {activePersona.style_profile.objectionHandling || '-'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">
                        System Prompt Terkompilasi (Dapat diedit manual)
                      </label>
                      <button
                        type="button"
                        onClick={handleSavePrompt}
                        className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                      >
                        Simpan Prompt
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={editedPrompt}
                      onChange={(e) => setEditedPrompt(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed"
                    />
                  </div>
                </div>

                {/* Sandbox Uji Persona */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-indigo-600" />
                      <h3 className="font-semibold text-slate-900">Sandbox Uji Persona</h3>
                    </div>
                    <GuideHelpButton
                      tab="trainer"
                      topicId="trainer-sandbox"
                      compact
                      label="Panduan Sandbox"
                    />
                  </div>
                  <form onSubmit={handleTestPersona} className="flex gap-2">
                    <input
                      type="text"
                      value={testInput}
                      onChange={(e) => setTestInput(e.target.value)}
                      placeholder="Ketik pesan simulasi customer..."
                      className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={testing}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {testing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      Uji Balas
                    </button>
                  </form>

                  {testResult && (
                    <div className="mt-4 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm">
                      <p className="whitespace-pre-wrap text-slate-900">{testResult.reply}</p>
                      <div className="flex flex-wrap gap-2 pt-2 text-[11px] text-slate-600">
                        <span>Few-shot sample terpakai: {testResult.fewShotSamples.length}</span>
                        <span>·</span>
                        <span>Sitasi RAG: {testResult.ragSources.length}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: TRAIN PERSONA */}
        {subTab === 'train' && (
          <form
            onSubmit={handleCreateAndTrain}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
          >
            <h3 className="text-lg font-bold text-slate-900">Latih Persona dari Sample Chat Anonim</h3>
            <p className="mt-1 text-xs text-slate-500">
              AI akan menganalisis gaya sapaan, pola menjawab keberatan, dan teknik closing dari
              sample yang dipilih.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Latih Ulang Persona yang Ada
                </label>
                <select
                  value={selectedPersonaId}
                  onChange={(e) => setSelectedPersonaId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.avatar_emoji} {p.name} (v{p.version})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Atau Buat Nama Persona Baru
                </label>
                <input
                  type="text"
                  value={newPersonaName}
                  onChange={(e) => setNewPersonaName(e.target.value)}
                  placeholder="mis. Admin Fast Closing Ramah"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Emoji & Deskripsi Singkat
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPersonaEmoji}
                    onChange={(e) => setNewPersonaEmoji(e.target.value)}
                    className="w-14 rounded-xl border border-slate-200 px-2 py-2 text-center text-sm"
                  />
                  <input
                    type="text"
                    value={newPersonaDesc}
                    onChange={(e) => setNewPersonaDesc(e.target.value)}
                    placeholder="Untuk promo & closing cepat"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Pilih Sample Chat Anonim sebagai Bahan Latih ({selectedSampleIds.length} dipilih)
                </label>
                {samples.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setSubTab('samples')}
                    className="text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    + Tambah Sample Anonim Dulu
                  </button>
                )}
              </div>

              {samples.length === 0 ? (
                <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500">
                  Belum ada sample chat anonim. Ambil sebagian chat dari <strong>Inbox Chat</strong>{' '}
                  atau tempel di tab <strong>Bank Sample Anonim</strong>.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {samples.map((s) => {
                    const checked = selectedSampleIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-xs transition ${
                          checked ? 'border-emerald-500 bg-emerald-50/50' : 'border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedSampleIds((prev) =>
                              prev.includes(s.id)
                                ? prev.filter((x) => x !== s.id)
                                : [...prev, s.id],
                            )
                          }
                          className="mt-0.5 h-4 w-4 accent-emerald-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">{s.title}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                              {s.scenario_tag}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-slate-600">
                            {s.anonymized_turns.map((t) => `${t.role}: ${t.text}`).join(' | ')}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={training || selectedSampleIds.length === 0}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {training ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {training ? 'Melatih Model Persona...' : 'Latih & Simpan Persona'}
            </button>
          </form>
        )}

        {/* TAB 3: BANK SAMPLE ANONIM */}
        {subTab === 'samples' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-emerald-600" />
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      Import / Tempel Sebagian Chat (Otomatis Anonim Tanpa Nama Asli)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Tempel export WhatsApp atau dialog Customer/Admin — nama asli otomatis disensor
                      menjadi [NAMA_CUSTOMER] dan peran diubah menjadi CUSTOMER & AGENT.
                    </p>
                  </div>
                </div>
                <GuideHelpButton
                  tab="trainer"
                  topicId="trainer-anonymizer"
                  compact
                  label="Panduan Anonimizer"
                />
              </div>

              <textarea
                rows={4}
                value={rawPaste}
                onChange={(e) => setRawPaste(e.target.value)}
                className="w-full rounded-xl border border-slate-200 p-3 text-xs"
              />

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={handlePreviewRaw}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  Proses & Preview Anonimisasi
                </button>
              </div>

              {rawPreview && (
                <div className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={rawTitle}
                      onChange={(e) => setRawTitle(e.target.value)}
                      placeholder="Judul Sample"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <select
                      value={rawScenario}
                      onChange={(e) => setRawScenario(e.target.value as ScenarioTag)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="closing">Closing</option>
                      <option value="pricing">Pricing</option>
                      <option value="objection">Objection</option>
                      <option value="greeting">Greeting</option>
                      <option value="followup">Follow Up</option>
                      <option value="general">General</option>
                    </select>
                    <input
                      type="text"
                      value={rawNote}
                      onChange={(e) => setRawNote(e.target.value)}
                      placeholder="Catatan pelatih (opsional)"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {rawPreview.map((t, i) => (
                      <div key={i} className="rounded-lg bg-white p-2">
                        <strong className={t.role === 'customer' ? 'text-slate-700' : 'text-emerald-700'}>
                          {t.role.toUpperCase()}:
                        </strong>{' '}
                        {t.text}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveRawSample}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Simpan ke Bank Sample Anonim
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {samples.map((s) => (
                <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{s.title}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        {s.scenario_tag}
                      </span>
                    </div>
                    <button
                      onClick={async () => {
                        await api.deleteSample(s.id);
                        await loadAll();
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 space-y-1 text-xs">
                    {s.anonymized_turns.map((t, idx) => (
                      <p key={idx} className="text-slate-700">
                        <span
                          className={`font-bold ${
                            t.role === 'customer' ? 'text-slate-700' : 'text-emerald-700'
                          }`}
                        >
                          {t.role.toUpperCase()}:
                        </span>{' '}
                        {t.text}
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
