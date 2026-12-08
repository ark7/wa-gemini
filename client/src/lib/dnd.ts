export const WA_DND_MIME = 'application/x-wa-gemini-item';

export type DragPayload =
  | {
      kind: 'local-file';
      path: string;
      name: string;
      mimeType: string;
      size?: number;
      mediaType?: string;
    }
  | {
      kind: 'drive-file';
      fileId: string;
      name: string;
      mimeType: string;
      size?: number;
      mediaType?: string;
    }
  | {
      kind: 'text-snippet';
      text: string;
      label?: string;
    };

export function setDragPayload(
  dt: DataTransfer,
  payload: DragPayload,
  plainFallback?: string,
): void {
  try {
    dt.setData(WA_DND_MIME, JSON.stringify(payload));
  } catch {
    // ignore unsupported custom mime errors
  }
  const fallbackText =
    plainFallback !== undefined
      ? plainFallback
      : payload.kind === 'text-snippet'
        ? payload.text
        : payload.name;
  dt.setData('text/plain', fallbackText);
  dt.effectAllowed = 'copy';
}

export function readDragPayload(dt: DataTransfer): DragPayload | null {
  try {
    const raw = dt.getData(WA_DND_MIME);
    if (raw) {
      const parsed = JSON.parse(raw) as DragPayload;
      if (parsed && typeof parsed === 'object' && 'kind' in parsed) {
        return parsed;
      }
    }
  } catch {
    // ignore invalid payload JSON
  }

  const plain = dt.getData('text/plain');
  if (plain && plain.trim()) {
    return { kind: 'text-snippet', text: plain };
  }
  return null;
}

export function extractDroppedFiles(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const fromFiles = Array.from(dt.files || []).filter((f): f is File => Boolean(f));
  if (fromFiles.length > 0) return fromFiles;

  const fromItems: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) fromItems.push(f);
      }
    }
  }
  return fromItems;
}

export function hasSupportedDragData(dt: DataTransfer): boolean {
  const types = Array.from(dt.types || []);
  return (
    types.includes(WA_DND_MIME) ||
    types.includes('Files') ||
    types.includes('text/plain')
  );
}

export const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
export const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

export function detectViewerTab(mimeType?: string | null, fileName?: string | null): 'doc' | 'sheet' | null {
  const mime = (mimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();

  if (
    mime === GOOGLE_SHEET_MIME ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.oasis.opendocument.spreadsheet' ||
    mime === 'text/csv' ||
    mime === 'text/tab-separated-values' ||
    /\.(xlsx|xls|ods|csv|tsv)$/i.test(name)
  ) {
    return 'sheet';
  }

  if (
    mime === GOOGLE_DOC_MIME ||
    mime === 'application/pdf' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/json' ||
    mime.startsWith('text/') ||
    /\.(pdf|docx|txt|md|markdown|html|htm|json|log|yaml|yml)$/i.test(name)
  ) {
    return 'doc';
  }

  return null;
}

export function formatSheetRowsForChat(headers: string[], rows: string[][]): string {
  return rows
    .map((row) => {
      const parts: string[] = [];
      const maxLen = Math.max(headers.length, row.length);
      for (let i = 0; i < maxLen; i += 1) {
        const val = (row[i] ?? '').trim();
        if (!val) continue;
        const col = (headers[i] ?? `Kolom ${i + 1}`).trim();
        parts.push(`${col}: ${val}`);
      }
      return parts.join(' | ');
    })
    .filter(Boolean)
    .join('\n');
}
