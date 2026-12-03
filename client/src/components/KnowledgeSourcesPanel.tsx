import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  Eye,
  Globe,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Send,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  DocumentCategory,
  KbAuthConfig,
  KbAuthType,
  KbHttpMethod,
  KbKeyValue,
  KbSource,
  KbSourcePreviewResult,
  KbSourceType,
  KbWebhookMode,
} from '../types';
import { GuideHelpButton } from './GuideHelpButton';

interface KnowledgeSourcesPanelProps {
  refreshSignal: number;
  onDocumentsChanged: () => Promise<void>;
  onNotice: (text: string) => void;
}

const SAMPLE_WEBHOOK_JSON = JSON.stringify(
  {
    title: 'Update Promo & Stok Gudang',
    products: [
      { sku: 'PRO-01', nama: 'Paket Pro Bisnis', harga: 599000, stok: 'Ready' },
      { sku: 'ENT-02', nama: 'Paket Enterprise', harga: 1499000, stok: 'Ready' },
    ],
  },
  null,
  2,
);

const CATEGORY_OPTIONS: Array<{ value: DocumentCategory; label: string }> = [
  { value: 'product', label: 'Katalog Produk & Harga' },
  { value: 'promo', label: 'Promo & Diskon' },
  { value: 'closing_script', label: 'Script Closing & Keberatan' },
  { value: 'faq', label: 'FAQ Customer' },
  { value: 'sop', label: 'SOP Layanan' },
  { value: 'other', label: 'Lainnya' },
];

const AUTH_OPTIONS: Array<{ value: KbAuthType; label: string }> = [
  { value: 'none', label: 'Tanpa Auth' },
  { value: 'bearer', label: 'Bearer Token' },
  { value: 'api_key', label: 'API Key (Header / Query)' },
  { value: 'basic', label: 'Basic Auth (User & Password)' },
  { value: 'custom_header', label: 'Custom Header Auth' },
];

export function KnowledgeSourcesPanel({
  refreshSignal,
  onDocumentsChanged,
  onNotice,
}: KnowledgeSourcesPanelProps) {
  const [sources, setSources] = useState<KbSource[]>([]);
  const [activeTab, setActiveTab] = useState<KbSourceType>('url');
  const [editingId, setEditingId] = useState<string | null>(null);

  // Common form fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('product');
  const [url, setUrl] = useState('');
  const [httpMethod, setHttpMethod] = useState<KbHttpMethod>('GET');
  const [queryParams, setQueryParams] = useState<KbKeyValue[]>([]);
  const [headers, setHeaders] = useState<KbKeyValue[]>([]);
  const [bodyJson, setBodyJson] = useState('');
  const [dataPath, setDataPath] = useState('');
  const [authType, setAuthType] = useState<KbAuthType>('none');
  const [authConfig, setAuthConfig] = useState<KbAuthConfig>({ apiKeyIn: 'header', apiKeyName: 'X-API-Key' });
  const [showUrlAdvanced, setShowUrlAdvanced] = useState(false);

  // Webhook fields
  const [webhookMode, setWebhookMode] = useState<KbWebhookMode>('replace');
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});
  const [selectedWebhookId, setSelectedWebhookId] = useState<string | null>(null);
  const [webhookTestSecret, setWebhookTestSecret] = useState('');
  const [webhookTestPayload, setWebhookTestPayload] = useState(SAMPLE_WEBHOOK_JSON);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Actions state
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<KbSourcePreviewResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const loadSources = async () => {
    const res = await api.listKnowledgeSources();
    setSources(res.sources);
  };

  useEffect(() => {
    loadSources().catch(() => {});
  }, [refreshSignal]);

  const resetForm = (tab?: KbSourceType) => {
    setEditingId(null);
    setName('');
    setCategory('product');
    setUrl('');
    setHttpMethod('GET');
    setQueryParams([]);
    setHeaders([]);
    setBodyJson('');
    setDataPath('');
    setAuthType('none');
    setAuthConfig({ apiKeyIn: 'header', apiKeyName: 'X-API-Key' });
    setWebhookMode('replace');
    setShowUrlAdvanced(false);
    setPreviewResult(null);
    setErrorText(null);
    if (tab) setActiveTab(tab);
  };

  const startEditSource = (src: KbSource) => {
    setActiveTab(src.source_type);
    setEditingId(src.id);
    setName(src.name);
    setCategory(src.category);
    setUrl(src.url);
    setHttpMethod(src.http_method);
    setQueryParams(src.query_params || []);
    setHeaders(src.headers || []);
    setBodyJson(src.body_json || '');
    setDataPath(src.data_path || '');
    setAuthType(src.auth_type);
    // Keep non-secret fields; clear masked secrets so backend retains existing secret unless re-typed
    setAuthConfig({
      apiKeyName: src.auth_config.apiKeyName || 'X-API-Key',
      apiKeyIn: src.auth_config.apiKeyIn || 'header',
      username: src.auth_config.username || '',
      headerName: src.auth_config.headerName || '',
    });
    setWebhookMode(src.webhook_mode);
    setShowUrlAdvanced(
      src.auth_type !== 'none' || (src.query_params?.length || 0) > 0 || (src.headers?.length || 0) > 0,
    );
    setPreviewResult(null);
    setErrorText(null);
    if (src.source_type === 'webhook') {
      setSelectedWebhookId(src.id);
      if (revealedSecrets[src.id]) {
        setWebhookTestSecret(revealedSecrets[src.id]);
      }
    }
  };

  const copyText = (key: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const handlePreview = async () => {
    if (!url.trim()) {
      setErrorText('Masukkan URL atau API endpoint terlebih dahulu.');
      return;
    }
    setPreviewing(true);
    setErrorText(null);
    setPreviewResult(null);
    try {
      const res = await api.previewKnowledgeSource({
        ...(editingId ? { sourceId: editingId } : {}),
        name: name.trim() || undefined,
        url: url.trim(),
        http_method: activeTab === 'url' ? 'GET' : httpMethod,
        query_params: queryParams.filter((p) => p.key.trim()),
        headers: headers.filter((h) => h.key.trim()),
        body_json: activeTab === 'api' && httpMethod !== 'GET' ? bodyJson : undefined,
        data_path: dataPath.trim() || undefined,
        auth_type: authType,
        auth_config: authConfig,
      });
      setPreviewResult(res.preview);
      if (!name.trim() && res.preview.extractedTitle) {
        setName(res.preview.extractedTitle);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Gagal mengambil preview sumber data.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSaveSource = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorText('Nama sumber data wajib diisi.');
      return;
    }
    if (activeTab !== 'webhook' && !url.trim()) {
      setErrorText('URL sumber data wajib diisi.');
      return;
    }

    setSaving(true);
    setErrorText(null);
    try {
      const payload = {
        name: name.trim(),
        source_type: activeTab,
        category,
        url: url.trim(),
        http_method: activeTab === 'url' ? ('GET' as KbHttpMethod) : httpMethod,
        query_params: queryParams.filter((p) => p.key.trim()),
        headers: headers.filter((h) => h.key.trim()),
        body_json: activeTab === 'api' && httpMethod !== 'GET' ? bodyJson : '',
        data_path: dataPath.trim(),
        auth_type: authType,
        auth_config: authConfig,
        webhook_mode: webhookMode,
      };

      if (editingId) {
        await api.updateKnowledgeSource(editingId, payload);
        if (activeTab !== 'webhook') {
          const synced = await api.syncKnowledgeSource(editingId);
          setPreviewResult(synced.preview);
          onNotice(
            `Sumber "${synced.source.name}" diperbarui & berhasil ditarik (${synced.document.chunk_count} chunk RAG).`,
          );
        } else {
          onNotice(`Konfigurasi Webhook "${payload.name}" diperbarui.`);
        }
        await Promise.all([loadSources(), onDocumentsChanged()]);
        setEditingId(null);
      } else {
        const res = await api.createKnowledgeSource({
          ...payload,
          syncImmediately: activeTab !== 'webhook',
        });
        await Promise.all([loadSources(), onDocumentsChanged()]);

        if (activeTab === 'webhook') {
          if (res.webhookSecret) {
            setRevealedSecrets((prev) => ({ ...prev, [res.source.id]: res.webhookSecret! }));
            setWebhookTestSecret(res.webhookSecret);
          }
          setSelectedWebhookId(res.source.id);
          resetForm('webhook');
          onNotice(`Endpoint Webhook "${res.source.name}" siap dipakai!`);
        } else if (res.syncError) {
          setErrorText(`Sumber tersimpan, tetapi tarikan awal gagal: ${res.syncError}`);
        } else {
          onNotice(
            `Sumber "${res.source.name}" berhasil ditarik & diindeks ke RAG (${res.document?.chunk_count || 0} chunk).`,
          );
          resetForm(activeTab);
        }
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Gagal menyimpan sumber data.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncNow = async (src: KbSource) => {
    setSyncingId(src.id);
    setErrorText(null);
    try {
      const res = await api.syncKnowledgeSource(src.id);
      setPreviewResult(res.preview);
      await Promise.all([loadSources(), onDocumentsChanged()]);
      onNotice(
        `Sync "${res.source.name}" berhasil (${res.document.chunk_count} chunk, ${res.preview.itemCount} item).`,
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Gagal sync sumber data.');
      await loadSources();
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteSource = async (src: KbSource) => {
    await api.deleteKnowledgeSource(src.id, true);
    if (editingId === src.id) resetForm();
    if (selectedWebhookId === src.id) setSelectedWebhookId(null);
    await Promise.all([loadSources(), onDocumentsChanged()]);
  };

  const handleRotateSecret = async (id: string) => {
    const res = await api.rotateKnowledgeWebhookSecret(id);
    setRevealedSecrets((prev) => ({ ...prev, [id]: res.webhookSecret }));
    setWebhookTestSecret(res.webhookSecret);
    await loadSources();
    onNotice('Secret webhook baru telah dibuat.');
  };

  const handleSendWebhookTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWebhookId || !webhookTestSecret.trim()) {
      setErrorText('Masukkan Secret Webhook terlebih dahulu untuk menguji endpoint.');
      return;
    }
    setTestingWebhook(true);
    setErrorText(null);
    try {
      const res = await api.sendKnowledgeWebhookTest(
        selectedWebhookId,
        webhookTestSecret.trim(),
        webhookTestPayload,
      );
      await Promise.all([loadSources(), onDocumentsChanged()]);
      onNotice(
        `Uji Webhook berhasil masuk RAG: "${res.document.title}" (${res.document.chunk_count} chunk, ${res.itemCount} item).`,
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Uji webhook gagal.');
    } finally {
      setTestingWebhook(false);
    }
  };

  const activeWebhook = sources.find((s) => s.id === selectedWebhookId && s.source_type === 'webhook');
  const fullWebhookUrl = activeWebhook
    ? `${window.location.origin}${activeWebhook.webhook_url_path}`
    : '';
  const displayWebhookSecret = activeWebhook
    ? revealedSecrets[activeWebhook.id] || webhookTestSecret || '<WEBHOOK_SECRET>'
    : '';

  const renderKeyValueEditor = (
    label: string,
    items: KbKeyValue[],
    setItems: (next: KbKeyValue[]) => void,
    keyPlaceholder: string,
    valPlaceholder: string,
  ) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-slate-700">{label}</label>
        <button
          type="button"
          onClick={() => setItems([...items, { key: '', value: '' }])}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-3 w-3" /> Tambah
        </button>
      </div>
      {items.length === 0 ? (
        <p className="text-[11px] text-slate-400">Belum ada {label.toLowerCase()}.</p>
      ) : (
        <div className="space-y-1.5">
          {items.map((item, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                type="text"
                value={item.key}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...next[idx], key: e.target.value };
                  setItems(next);
                }}
                placeholder={keyPlaceholder}
                className="w-1/3 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={item.value}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...next[idx], value: e.target.value };
                  setItems(next);
                }}
                placeholder={valPlaceholder}
                className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => setItems(items.filter((_, i) => i !== idx))}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderAuthFields = () => (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-center gap-2">
        <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
        <label className="text-xs font-semibold text-slate-700">Autentikasi</label>
        <select
          value={authType}
          onChange={(e) => setAuthType(e.target.value as KbAuthType)}
          className="ml-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium"
        >
          {AUTH_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {authType === 'bearer' && (
        <input
          type="password"
          value={authConfig.token || ''}
          onChange={(e) => setAuthConfig({ ...authConfig, token: e.target.value })}
          placeholder={
            editingId
              ? 'Kosongkan untuk tetap memakai Bearer Token tersimpan...'
              : 'Bearer Token (tanpa kata "Bearer ")'
          }
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
      )}

      {authType === 'api_key' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select
            value={authConfig.apiKeyIn || 'header'}
            onChange={(e) =>
              setAuthConfig({ ...authConfig, apiKeyIn: e.target.value as 'header' | 'query' })
            }
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="header">Kirim di Header</option>
            <option value="query">Kirim di Query Param</option>
          </select>
          <input
            type="text"
            value={authConfig.apiKeyName || ''}
            onChange={(e) => setAuthConfig({ ...authConfig, apiKeyName: e.target.value })}
            placeholder={authConfig.apiKeyIn === 'query' ? 'Nama param (api_key)' : 'Nama header (X-API-Key)'}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="password"
            value={authConfig.apiKeyValue || ''}
            onChange={(e) => setAuthConfig({ ...authConfig, apiKeyValue: e.target.value })}
            placeholder={editingId ? 'Isi untuk mengganti API Key' : 'Nilai API Key'}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
        </div>
      )}

      {authType === 'basic' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={authConfig.username || ''}
            onChange={(e) => setAuthConfig({ ...authConfig, username: e.target.value })}
            placeholder="Username"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="password"
            value={authConfig.password || ''}
            onChange={(e) => setAuthConfig({ ...authConfig, password: e.target.value })}
            placeholder={editingId ? 'Kosongkan untuk pertahankan password' : 'Password'}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
        </div>
      )}

      {authType === 'custom_header' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={authConfig.headerName || ''}
            onChange={(e) => setAuthConfig({ ...authConfig, headerName: e.target.value })}
            placeholder="Nama Header (mis. X-Tenant-Secret)"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="password"
            value={authConfig.headerValue || ''}
            onChange={(e) => setAuthConfig({ ...authConfig, headerValue: e.target.value })}
            placeholder={editingId ? 'Kosongkan untuk pertahankan value' : 'Nilai Header'}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">
              <Globe className="h-5 w-5 text-emerald-600" />
              Tarik Sumber Data Eksternal ke RAG (URL / API / Webhook)
            </h3>
            <GuideHelpButton
              tab="knowledge"
              topicId="knowledge-external-sources"
              compact
              label="Panduan URL / API / Webhook"
            />
          </div>
          <p className="text-xs text-slate-500">
            Ambil data dari halaman web/dokumen URL, REST API internal/publik (Bearer, API Key,
            Basic, Parameter, Custom Header), atau terima push realtime lewat Webhook.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => resetForm('url')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              activeTab === 'url' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Tarik URL
          </button>
          <button
            type="button"
            onClick={() => resetForm('api')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              activeTab === 'api' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            API Endpoint
          </button>
          <button
            type="button"
            onClick={() => resetForm('webhook')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              activeTab === 'webhook' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Webhook className="h-3.5 w-3.5" />
            Webhook
          </button>
        </div>
      </div>

      {errorText && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {errorText}
        </div>
      )}

      {/* Source Editor Form */}
      <form onSubmit={(e) => void handleSaveSource(e)} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
            {editingId
              ? `Edit Sumber (${activeTab.toUpperCase()})`
              : activeTab === 'url'
                ? 'Tambah Sumber Halaman Web / File URL'
                : activeTab === 'api'
                  ? 'Tambah Koneksi API Endpoint'
                  : 'Buat Endpoint Webhook Penerima Data'}
          </span>
          {editingId && (
            <button
              type="button"
              onClick={() => resetForm(activeTab)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" /> Batal Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Sumber Data *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                activeTab === 'url'
                  ? 'mis. Halaman Pricelist Website'
                  : activeTab === 'api'
                    ? 'mis. API Katalog ERP Kantor'
                    : 'mis. Webhook Update Produk CRM'
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Kategori RAG</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as DocumentCategory)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeTab !== 'webhook' && (
          <>
            <div className="flex flex-wrap gap-2">
              {activeTab === 'api' && (
                <select
                  value={httpMethod}
                  onChange={(e) => setHttpMethod(e.target.value as KbHttpMethod)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                </select>
              )}
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={
                  activeTab === 'url'
                    ? 'https://contoh.com/katalog atau http://192.168.1.10:8080/pricelist.md'
                    : 'https://api.tokoku.id/v1/products atau http://127.0.0.1:4000/api/items'
                }
                className="min-w-60 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
              {activeTab === 'url' && (
                <button
                  type="button"
                  onClick={() => setShowUrlAdvanced((v) => !v)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {showUrlAdvanced ? 'Sembunyikan Auth/Param' : '+ Auth & Parameter'}
                </button>
              )}
            </div>

            {(activeTab === 'api' || showUrlAdvanced) && (
              <div className="space-y-3 pt-1">
                {renderAuthFields()}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {renderKeyValueEditor(
                    'Query Parameters',
                    queryParams,
                    setQueryParams,
                    'status',
                    'active',
                  )}
                  {renderKeyValueEditor(
                    'Custom Headers',
                    headers,
                    setHeaders,
                    'Accept-Language',
                    'id-ID',
                  )}
                </div>

                {activeTab === 'api' && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        JSON Data Path (opsional)
                      </label>
                      <input
                        type="text"
                        value={dataPath}
                        onChange={(e) => setDataPath(e.target.value)}
                        placeholder="mis. data.products atau items"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    {httpMethod !== 'GET' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          JSON Request Body ({httpMethod})
                        </label>
                        <textarea
                          rows={2}
                          value={bodyJson}
                          onChange={(e) => setBodyJson(e.target.value)}
                          placeholder='{"category": "all", "limit": 50}'
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={previewing || !url.trim()}
                onClick={() => void handlePreview()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                Uji &amp; Preview Data
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                {editingId ? 'Simpan & Tarik Ulang ke RAG' : 'Simpan & Tarik ke RAG'}
              </button>
            </div>
          </>
        )}

        {activeTab === 'webhook' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mode Pembaruan Dokumen
                </label>
                <select
                  value={webhookMode}
                  onChange={(e) => setWebhookMode(e.target.value as KbWebhookMode)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="replace">Replace (Timpa dokumen webhook sebelumnya)</option>
                  <option value="append">Append (Tambah dokumen baru tiap push masuk)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  JSON Data Path Payload (opsional)
                </label>
                <input
                  type="text"
                  value={dataPath}
                  onChange={(e) => setDataPath(e.target.value)}
                  placeholder="mis. products atau data.items"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Webhook className="h-3.5 w-3.5" />}
              {editingId ? 'Simpan Perubahan Webhook' : 'Buat Endpoint Webhook'}
            </button>
          </div>
        )}
      </form>

      {/* Live Fetch Preview Box */}
      {previewResult && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-indigo-950">
              Preview Hasil Tarikan ({previewResult.extractedTitle})
            </span>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded bg-white px-2 py-0.5 font-semibold text-emerald-700">
                HTTP {previewResult.httpStatus}
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-slate-600">
                {previewResult.contentType}
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-slate-600">
                {previewResult.itemCount} item · {previewResult.charCount} karakter ·{' '}
                {previewResult.latencyMs}ms
              </span>
            </div>
          </div>
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-indigo-100 bg-white p-2.5 font-mono text-[11px] text-slate-700">
            {previewResult.previewText || '(kosong)'}
          </pre>
        </div>
      )}

      {/* Active Webhook Inspector & Tester */}
      {activeWebhook && (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-emerald-950">
              Endpoint Webhook: {activeWebhook.name}
            </span>
            <button
              type="button"
              onClick={() => void handleRotateSecret(activeWebhook.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              <RotateCw className="h-3 w-3" /> Rotate Secret
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div className="rounded-lg border border-emerald-200 bg-white p-2">
              <p className="text-[10px] font-semibold uppercase text-slate-400">Webhook URL (POST)</p>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <code className="truncate text-[11px] text-slate-800">{fullWebhookUrl}</code>
                <button
                  type="button"
                  onClick={() => copyText('url', fullWebhookUrl)}
                  className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100"
                >
                  {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-white p-2">
              <p className="text-[10px] font-semibold uppercase text-slate-400">
                Secret (Bearer / X-Webhook-Secret / HMAC)
              </p>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <code className="truncate text-[11px] text-slate-800">
                  {revealedSecrets[activeWebhook.id] || activeWebhook.webhook_secret_masked}
                </code>
                {revealedSecrets[activeWebhook.id] && (
                  <button
                    type="button"
                    onClick={() => copyText('secret', revealedSecrets[activeWebhook.id])}
                    className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    {copiedKey === 'secret' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] text-emerald-300">
{`curl -X POST "${fullWebhookUrl}" \\
  -H "Authorization: Bearer ${displayWebhookSecret}" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"Update Stok","products":[{"nama":"Paket Pro","harga":599000}]}'`}
          </pre>

          <form onSubmit={(e) => void handleSendWebhookTest(e)} className="space-y-2 border-t border-emerald-200/80 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={webhookTestSecret}
                onChange={(e) => setWebhookTestSecret(e.target.value)}
                placeholder="Tempel Secret Webhook untuk test kirim..."
                className="min-w-56 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={testingWebhook}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {testingWebhook ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Kirim Uji Webhook
              </button>
            </div>
            <textarea
              rows={3}
              value={webhookTestPayload}
              onChange={(e) => setWebhookTestPayload(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px]"
            />
          </form>
        </div>
      )}

      {/* Saved Sources List */}
      <div className="space-y-2 border-t border-slate-100 pt-3">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
          Sumber Data Terhubung ({sources.length})
        </h4>
        {sources.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
            Belum ada sumber eksternal tersimpan. Tambahkan URL, API endpoint, atau Webhook di atas.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {sources.map((src) => (
              <div key={src.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-slate-900">{src.name}</span>
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      {src.source_type}
                    </span>
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      {src.category}
                    </span>
                    {src.auth_type !== 'none' && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                        Auth: {src.auth_type}
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        src.last_status === 'success'
                          ? 'bg-emerald-100 text-emerald-800'
                          : src.last_status === 'error'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {src.last_status === 'success'
                        ? 'Synced'
                        : src.last_status === 'error'
                          ? 'Error'
                          : 'Idle'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">
                    {src.source_type === 'webhook'
                      ? `POST ${src.webhook_url_path} · Mode: ${src.webhook_mode}`
                      : `${src.http_method} ${src.url}${src.data_path ? ` · Path: ${src.data_path}` : ''}`}
                    {src.last_synced_at
                      ? ` · Sync: ${new Date(src.last_synced_at).toLocaleString('id-ID')}`
                      : ''}
                  </p>
                  {src.last_error && (
                    <p className="mt-0.5 text-[11px] text-rose-600">{src.last_error}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {src.source_type === 'webhook' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWebhookId(src.id);
                        if (revealedSecrets[src.id]) setWebhookTestSecret(revealedSecrets[src.id]);
                      }}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      Detail / Uji
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={syncingId === src.id}
                      onClick={() => void handleSyncNow(src)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${syncingId === src.id ? 'animate-spin' : ''}`} />
                      Sync Sekarang
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startEditSource(src)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                    title="Edit sumber"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSource(src)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Hapus sumber & dokumennya"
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
  );
}
