import { HelpCircle } from 'lucide-react';
import type { NavTab } from './Sidebar';
import { useGuide } from './GuideContext';

interface GuideHelpButtonProps {
  tab: NavTab;
  topicId?: string;
  label?: string;
  compact?: boolean;
  title?: string;
  className?: string;
}

export function GuideHelpButton({
  tab,
  topicId,
  label,
  compact = false,
  title,
  className = '',
}: GuideHelpButtonProps) {
  const { openGuide } = useGuide();

  const displayLabel = label ?? (compact ? 'Panduan' : 'Panduan Fitur');
  const buttonTitle =
    title ?? (label ? `Buka Panduan: ${label}` : 'Buka User Guide Interaktif untuk bagian ini');

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        openGuide(tab, topicId);
      }}
      title={buttonTitle}
      className={
        compact
          ? `inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 hover:text-indigo-900 ${className}`
          : `inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 hover:text-indigo-900 ${className}`
      }
    >
      <HelpCircle className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
      <span>{displayLabel}</span>
    </button>
  );
}
