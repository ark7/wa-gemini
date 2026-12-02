import { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Sparkles,
  X,
} from 'lucide-react';
import type { NavTab } from './Sidebar';
import { USER_GUIDES } from '../data/userGuides';

interface UserGuideDrawerProps {
  activeTab: NavTab;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}

export function UserGuideDrawer({ activeTab, open, onToggle, onClose }: UserGuideDrawerProps) {
  const guide = USER_GUIDES[activeTab];
  const [expandedCase, setExpandedCase] = useState<number>(0);

  useEffect(() => {
    setExpandedCase(0);
  }, [activeTab]);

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
      className="fixed top-0 right-0 bottom-0 z-40 flex w-90 max-w-[92vw] flex-col border-l border-slate-200 bg-white shadow-2xl sm:w-96"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-indigo-50/90 to-emerald-50/60 px-4 py-3.5">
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

      {/* Scrollable Content */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-xs">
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

        {/* Contoh Use Case */}
        <div>
          <h4 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            Contoh Use Case Nyata
          </h4>
          <div className="space-y-2.5">
            {guide.useCases.map((uc, idx) => {
              const isOpen = expandedCase === idx;
              return (
                <div
                  key={uc.title}
                  className={`overflow-hidden rounded-xl border transition ${
                    isOpen ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCase(isOpen ? -1 : idx)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                  >
                    <span className="font-bold text-slate-900">{uc.title}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                        isOpen ? 'rotate-180 text-indigo-600' : ''
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="space-y-2.5 border-t border-indigo-100 bg-white/80 px-3.5 py-3 text-slate-700">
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
      </div>
    </aside>
  );
}
