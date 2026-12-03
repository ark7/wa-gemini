import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { NavTab } from './Sidebar';
import { MENU_ORDER, USER_GUIDES, type GuideUseCase } from '../data/userGuides';

interface UserGuideDrawerProps {
  activeTab: NavTab;
  guideTab: NavTab;
  focusTopicId: string | null;
  focusNonce: number;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelectGuideTab: (tab: NavTab) => void;
  onNavigateToTab: (tab: NavTab) => void;
}

interface SearchHit {
  tab: NavTab;
  menuTitle: string;
  useCase?: GuideUseCase;
  snippet: string;
}

export function UserGuideDrawer({
  activeTab,
  guideTab,
  focusTopicId,
  focusNonce,
  open,
  onToggle,
  onClose,
  onSelectGuideTab,
  onNavigateToTab,
}: UserGuideDrawerProps) {
  const guide = USER_GUIDES[guideTab];
  const [expandedCase, setExpandedCase] = useState<number>(0);
  const [highlightedTopicId, setHighlightedTopicId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const topicRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Auto-expand and scroll to requested feature topic
  useEffect(() => {
    if (!open) return;
    if (focusTopicId) {
      const idx = guide.useCases.findIndex((uc) => uc.id === focusTopicId);
      if (idx >= 0) {
        setExpandedCase(idx);
        setHighlightedTopicId(focusTopicId);
        const timer = setTimeout(() => {
          topicRefs.current[focusTopicId]?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
          });
        }, 70);
        const clearHighlight = setTimeout(() => {
          setHighlightedTopicId((curr) => (curr === focusTopicId ? null : curr));
        }, 2800);
        return () => {
          clearTimeout(timer);
          clearTimeout(clearHighlight);
        };
      }
    }
    setExpandedCase(0);
    setHighlightedTopicId(null);
  }, [guideTab, focusTopicId, focusNonce, open, guide.useCases]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const searchResults = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];

    for (const { tab } of MENU_ORDER) {
      const menu = USER_GUIDES[tab];
      const menuText = `${menu.title} ${menu.subtitle} ${menu.summary} ${menu.quickSteps.join(' ')} ${menu.tips.join(' ')}`.toLowerCase();
      if (menuText.includes(q)) {
        hits.push({
          tab,
          menuTitle: menu.title,
          snippet: menu.subtitle,
        });
      }
      for (const uc of menu.useCases) {
        const ucText = `${uc.title} ${uc.featureBadge || ''} ${(uc.keywords || []).join(' ')} ${uc.situation} ${uc.steps.join(' ')} ${uc.result}`.toLowerCase();
        if (ucText.includes(q)) {
          hits.push({
            tab,
            menuTitle: menu.title,
            useCase: uc,
            snippet: uc.situation,
          });
        }
      }
    }
    return hits.slice(0, 12);
  }, [searchQuery]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        title="Buka Panduan & Contoh Use Case Menu Ini"
        className="fixed top-1/2 right-0 z-40 flex -translate-y-1/2 items-center gap-1.5 rounded-l-2xl border border-r-0 border-indigo-200 bg-white py-3 pr-2.5 pl-3 text-xs font-bold text-indigo-700 shadow-lg transition hover:bg-indigo-50"
      >
        <ChevronLeft className="h-4 w-4 text-indigo-500" />
        <BookOpen className="h-4 w-4 text-indigo-600" />
        <span className="[writing-mode:vertical-rl] rotate-180 tracking-wide">Panduan</span>
      </button>
    );
  }

  return (
    <aside
      aria-label={`Panduan ${guide.title}`}
      className="fixed top-0 right-0 bottom-0 z-40 flex w-96 max-w-[94vw] flex-col border-l border-slate-200 bg-white shadow-2xl sm:w-[27rem]"
    >
      {/* Header */}
      <div className="border-b border-slate-200 bg-gradient-to-r from-indigo-50/90 to-emerald-50/60 px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600">
              <BookOpen className="h-3.5 w-3.5" />
              <span>User Guide Interaktif</span>
            </div>
            <h3 className="mt-0.5 text-sm font-bold text-slate-900">{guide.title}</h3>
            <p className="text-xs text-slate-600">{guide.subtitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Sembunyikan Panduan (Esc)"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ChevronRight className="h-3.5 w-3.5" />
            Hide
            <X className="h-3 w-3" />
          </button>
        </div>

        {/* Cross-menu search & quick switcher */}
        <div className="mt-3 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari panduan fitur (mis. label, QR, webhook, +62, port)..."
              className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Bersihkan pencarian"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {MENU_ORDER.map((item) => {
              const selected = guideTab === item.tab;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setHighlightedTopicId(null);
                    onSelectGuideTab(item.tab);
                  }}
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    selected
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-xs">
        {searchQuery.trim() ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <span>Hasil Pencarian ({searchResults.length})</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-indigo-600 hover:underline"
              >
                Kembali ke Panduan Menu
              </button>
            </div>

            {searchResults.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-slate-500">
                Tidak ada topik yang cocok dengan &ldquo;{searchQuery}&rdquo;. Coba kata kunci lain
                seperti <code>label</code>, <code>QR</code>, <code>webhook</code>,{' '}
                <code>mixing</code>, atau <code>port</code>.
              </div>
            ) : (
              searchResults.map((hit, idx) => (
                <button
                  key={`${hit.tab}-${hit.useCase?.id || 'menu'}-${idx}`}
                  type="button"
                  onClick={() => {
                    onSelectGuideTab(hit.tab);
                    setSearchQuery('');
                    if (hit.useCase) {
                      const targetIdx = USER_GUIDES[hit.tab].useCases.findIndex(
                        (u) => u.id === hit.useCase!.id,
                      );
                      setExpandedCase(targetIdx >= 0 ? targetIdx : 0);
                      setHighlightedTopicId(hit.useCase.id);
                      setTimeout(() => {
                        topicRefs.current[hit.useCase!.id]?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'nearest',
                        });
                      }, 80);
                    } else {
                      setExpandedCase(0);
                    }
                  }}
                  className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                      {MENU_ORDER.find((m) => m.tab === hit.tab)?.shortLabel || hit.tab}
                    </span>
                    {hit.useCase?.featureBadge && (
                      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        {hit.useCase.featureBadge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-bold text-slate-900">
                    {hit.useCase ? hit.useCase.title : hit.menuTitle}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-slate-600">{hit.snippet}</p>
                </button>
              ))
            )}
          </div>
        ) : (
          <>
            {guideTab !== activeTab && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900">
                <span>
                  Anda sedang membaca panduan menu{' '}
                  <strong>{MENU_ORDER.find((m) => m.tab === guideTab)?.shortLabel}</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateToTab(guideTab)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700"
                >
                  Buka Menu Ini
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Ringkasan */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 leading-relaxed text-slate-700">
              {guide.summary}
            </div>

            {/* Langkah Cepat */}
            <div>
              <h4 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Langkah Cepat di Menu Ini
              </h4>
              <ol className="space-y-2">
                {guide.quickSteps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-slate-700">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Panduan Per Fitur & Contoh Use Case */}
            <div>
              <h4 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                Panduan Fitur &amp; Contoh Use Case
              </h4>
              <div className="space-y-2.5">
                {guide.useCases.map((uc, idx) => {
                  const isOpen = expandedCase === idx;
                  const isHighlighted = highlightedTopicId === uc.id;
                  return (
                    <div
                      key={uc.id}
                      ref={(el) => {
                        topicRefs.current[uc.id] = el;
                      }}
                      className={`overflow-hidden rounded-xl border transition ${
                        isHighlighted
                          ? 'border-emerald-400 bg-emerald-50/50 ring-2 ring-emerald-400/70'
                          : isOpen
                            ? 'border-indigo-200 bg-indigo-50/40'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedCase(isOpen ? -1 : idx)}
                        className="flex w-full items-start justify-between gap-2 px-3.5 py-2.5 text-left"
                      >
                        <div className="min-w-0 space-y-1">
                          {uc.featureBadge && (
                            <span className="inline-block rounded-md bg-indigo-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              {uc.featureBadge}
                            </span>
                          )}
                          <p className="font-bold text-slate-900">{uc.title}</p>
                        </div>
                        <ChevronDown
                          className={`mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                            isOpen ? 'rotate-180 text-indigo-600' : ''
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div className="space-y-2.5 border-t border-indigo-100 bg-white/85 px-3.5 py-3 text-slate-700">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                              Situasi
                            </span>
                            <p className="mt-0.5 leading-relaxed">{uc.situation}</p>
                          </div>

                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-600">
                              Langkah yang Dilakukan
                            </span>
                            <ul className="mt-1 list-disc space-y-1 pl-4 leading-relaxed">
                              {uc.steps.map((s, sIdx) => (
                                <li key={sIdx}>{s}</li>
                              ))}
                            </ul>
                          </div>

                          <div className="rounded-lg bg-emerald-50 px-2.5 py-2 text-emerald-900">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                              Hasil:
                            </span>{' '}
                            {uc.result}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Tips Penting */}
            {guide.tips.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-amber-950">
                <div className="mb-1 flex items-center gap-1.5 font-bold text-amber-900">
                  <Lightbulb className="h-4 w-4 text-amber-600" />
                  Tips Praktis Tim CS
                </div>
                <ul className="space-y-1 leading-relaxed text-amber-900">
                  {guide.tips.map((tip, idx) => (
                    <li key={idx}>• {tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
