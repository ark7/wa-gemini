import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import * as XLSX from 'xlsx';
import type {
  DocViewerSection,
  FileViewerPayload,
  SheetCellMerge,
  SheetViewerTab,
} from '../types.js';

export const MAX_VIEWER_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_DOC_TEXT_CHARS = 250_000;
export const MAX_SHEET_ROWS = 2000;

export const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
export const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

export function classifyViewerKind(mimeType: string, fileName?: string): 'doc' | 'sheet' | null {
  const mime = (mimeType || '').toLowerCase();
  const ext = (fileName || '').toLowerCase();

  if (
    mime === GOOGLE_SHEET_MIME ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.oasis.opendocument.spreadsheet' ||
    mime === 'text/csv' ||
    mime === 'text/tab-separated-values' ||
    /\.(xlsx|xls|ods|csv|tsv)$/i.test(ext)
  ) {
    return 'sheet';
  }

  if (
    mime === GOOGLE_DOC_MIME ||
    mime === 'application/pdf' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/json' ||
    mime.startsWith('text/') ||
    /\.(pdf|docx|txt|md|markdown|html|htm|json|log|yaml|yml)$/i.test(ext)
  ) {
    return 'doc';
  }

  return null;
}

function detectDelimiter(sample: string): string {
  const lines = sample.split(/\r?\n/).filter((l) => l.trim()).slice(0, 5);
  if (lines.length === 0) return ',';
  const countOutsideQuotes = (line: string, delim: string) => {
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === delim) {
        count += 1;
      }
    }
    return count;
  };

  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const score = lines.reduce((sum, l) => sum + countOutsideQuotes(l, delim), 0);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return bestScore > 0 ? best : ',';
}

/**
 * Parse RFC-4180 style CSV/TSV with quoted fields and auto-detected delimiter (`,` / `;` / `\t`).
 */
export function parseCsvRows(raw: string, forcedDelimiter?: string): string[][] {
  const clean = raw.replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];
  const delim = forcedDelimiter || detectDelimiter(clean);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && ch === delim) {
      row.push(cell.trim());
      cell = '';
      continue;
    }

    if (!inQuotes && (ch === '\r' || ch === '\n')) {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i += 1;
      }
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }

    cell += ch;
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  while (rows.length > 0 && !rows[rows.length - 1].some((c) => c.length > 0)) {
    rows.pop();
  }
  return rows;
}

function buildSheetTabFromMatrix(
  name: string,
  matrix: unknown[][],
  worksheet?: XLSX.WorkSheet,
): SheetViewerTab {
  const decodedRange = worksheet?.['!ref'] ? XLSX.utils.decode_range(worksheet['!ref']) : null;
  const rangeStartRow = decodedRange ? decodedRange.s.r : 0;
  const rangeStartCol = decodedRange ? decodedRange.s.c : 0;

  const rawRows: string[][] = matrix.map((r) =>
    (Array.isArray(r) ? r : []).map((cell) =>
      cell === null || cell === undefined ? '' : String(cell).trim(),
    ),
  );

  // Trim only trailing completely empty rows (preserving internal blank separator rows & exact row positions)
  const readCellNote = (wsRow: number, wsCol: number): string => {
    if (!worksheet) return '';
    const addr = XLSX.utils.encode_cell({ r: wsRow, c: wsCol });
    const cell = worksheet[addr] as { c?: Array<{ t?: string; a?: string }> } | undefined;
    if (!cell || !Array.isArray(cell.c) || cell.c.length === 0) return '';
    return cell.c
      .map((comment) => {
        const text = String(comment?.t || '').trim();
        const author = String(comment?.a || '').trim();
        if (!text) return '';
        return author && !text.startsWith(author) ? `${author}: ${text}` : text;
      })
      .filter(Boolean)
      .join('\n---\n')
      .trim();
  };

  let lastNonEmptyRowIdx = -1;
  for (let i = rawRows.length - 1; i >= 0; i -= 1) {
    if (rawRows[i].some((c) => c.length > 0)) {
      lastNonEmptyRowIdx = i;
      break;
    }
  }

  // Also check if any worksheet cell note exists beyond lastNonEmptyRowIdx
  if (worksheet && decodedRange) {
    const maxWsRow = Math.min(decodedRange.e.r, rangeStartRow + MAX_SHEET_ROWS - 1);
    for (let wsRow = maxWsRow; wsRow >= rangeStartRow + lastNonEmptyRowIdx + 1; wsRow -= 1) {
      let foundNote = false;
      for (let wsCol = rangeStartCol; wsCol <= decodedRange.e.c; wsCol += 1) {
        if (readCellNote(wsRow, wsCol)) {
          foundNote = true;
          break;
        }
      }
      if (foundNote) {
        lastNonEmptyRowIdx = wsRow - rangeStartRow;
        while (rawRows.length <= lastNonEmptyRowIdx) {
          rawRows.push([]);
        }
        break;
      }
    }
  }

  if (lastNonEmptyRowIdx < 0) {
    return {
      name,
      headers: [],
      rows: [],
      totalRows: 0,
      truncated: false,
      startRow: rangeStartRow + 1,
    };
  }

  const trimmedRows = rawRows.slice(0, lastNonEmptyRowIdx + 1);
  const totalRows = trimmedRows.length;
  const truncated = totalRows > MAX_SHEET_ROWS;
  const visibleRowsRaw = truncated ? trimmedRows.slice(0, MAX_SHEET_ROWS) : trimmedRows;

  // Compute max column width across all visible cells, notes, and merges (trimming trailing empty columns)
  let maxCols = 1;
  for (const r of visibleRowsRaw) {
    for (let c = r.length - 1; c >= 0; c -= 1) {
      if (r[c].length > 0) {
        if (c + 1 > maxCols) maxCols = c + 1;
        break;
      }
    }
  }

  const rawMerges = Array.isArray(worksheet?.['!merges']) ? worksheet['!merges'] : [];
  for (const m of rawMerges) {
    const relStartR = m.s.r - rangeStartRow;
    const relEndC = m.e.c - rangeStartCol;
    if (relStartR >= 0 && relStartR < visibleRowsRaw.length && relEndC + 1 > maxCols) {
      maxCols = relEndC + 1;
    }
  }

  if (worksheet && decodedRange) {
    const scanCols = Math.max(maxCols, decodedRange.e.c - rangeStartCol + 1);
    for (let rIdx = 0; rIdx < visibleRowsRaw.length; rIdx += 1) {
      const wsRow = rangeStartRow + rIdx;
      for (let c = scanCols - 1; c >= maxCols; c -= 1) {
        if (readCellNote(wsRow, rangeStartCol + c)) {
          maxCols = c + 1;
          break;
        }
      }
    }
  }

  const padRow = (r: string[]) => {
    const copy = r.slice(0, maxCols);
    while (copy.length < maxCols) copy.push('');
    return copy;
  };

  // Plain spreadsheet column letters (A, B, C, ..., Z, AA, ...) — NEVER auto-promoted from Row 1
  const headers = Array.from({ length: maxCols }, (_, idx) =>
    XLSX.utils.encode_col(rangeStartCol + idx),
  );
  const rows = visibleRowsRaw.map(padRow);

  // Extract cellNotes uniformly across ALL rows including Row 1 (0:c)
  let cellNotes: Record<string, string> | undefined;
  if (worksheet) {
    const notes: Record<string, string> = {};
    for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
      const wsRow = rangeStartRow + rIdx;
      for (let c = 0; c < maxCols; c += 1) {
        const note = readCellNote(wsRow, rangeStartCol + c);
        if (note) notes[`${rIdx}:${c}`] = note;
      }
    }
    if (Object.keys(notes).length > 0) {
      cellNotes = notes;
    }
  }

  // Extract relative merged-cell spans within the visible grid
  const merges: SheetCellMerge[] = [];
  for (const m of rawMerges) {
    const r = m.s.r - rangeStartRow;
    const c = m.s.c - rangeStartCol;
    const endR = Math.min(rows.length - 1, m.e.r - rangeStartRow);
    const endC = Math.min(maxCols - 1, m.e.c - rangeStartCol);
    if (r < 0 || c < 0 || r > endR || c > endC) continue;
    const rowSpan = endR - r + 1;
    const colSpan = endC - c + 1;
    if (rowSpan > 1 || colSpan > 1) {
      merges.push({ r, c, rowSpan, colSpan });
    }
  }

  return {
    name,
    headers,
    rows,
    totalRows,
    truncated,
    startRow: rangeStartRow + 1,
    ...(cellNotes ? { cellNotes } : {}),
    ...(merges.length > 0 ? { merges } : {}),
  };
}

function splitTextIntoSections(rawText: string): {
  sections: DocViewerSection[];
  fullText: string;
  truncated: boolean;
} {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const truncated = normalized.length > MAX_DOC_TEXT_CHARS;
  const fullText = truncated ? `${normalized.slice(0, MAX_DOC_TEXT_CHARS)}\n\n... [Terpotong]` : normalized;

  const blocks = fullText
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const sections: DocViewerSection[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const lines = block.split('\n');
    const first = lines[0]?.trim() || '';
    const headingMatch = first.match(/^#{1,4}\s+(.+)$/);

    if (headingMatch && lines.length > 1) {
      sections.push({
        id: `sec-${sections.length + 1}`,
        heading: headingMatch[1].trim(),
        text: lines.slice(1).join('\n').trim(),
      });
    } else if (headingMatch && i + 1 < blocks.length && !/^#{1,4}\s+/.test(blocks[i + 1].trim())) {
      sections.push({
        id: `sec-${sections.length + 1}`,
        heading: headingMatch[1].trim(),
        text: blocks[i + 1],
      });
      i += 1;
    } else if (headingMatch) {
      sections.push({
        id: `sec-${sections.length + 1}`,
        heading: headingMatch[1].trim(),
        text: headingMatch[1].trim(),
      });
    } else {
      sections.push({
        id: `sec-${sections.length + 1}`,
        text: block,
      });
    }
  }

  if (sections.length === 0 && fullText) {
    sections.push({ id: 'sec-1', text: fullText });
  }

  return { sections, fullText, truncated };
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ');
}

export async function parseFileForViewer(input: {
  buffer: Buffer;
  fileName: string;
  mimeType?: string;
  source: 'local' | 'drive' | 'upload';
  pathOrId?: string;
}): Promise<FileViewerPayload> {
  if (input.buffer.byteLength > MAX_VIEWER_FILE_BYTES) {
    throw new Error('Ukuran file melebihi batas preview viewer (15 MB).');
  }

  const mimeType = (input.mimeType || 'application/octet-stream').toLowerCase();
  const ext = input.fileName.toLowerCase();
  const kind = classifyViewerKind(mimeType, input.fileName);

  if (kind === 'sheet') {
    if (ext.endsWith('.csv') || ext.endsWith('.tsv') || mimeType === 'text/csv' || mimeType === 'text/tab-separated-values') {
      const forcedDelim = ext.endsWith('.tsv') || mimeType === 'text/tab-separated-values' ? '\t' : undefined;
      const matrix = parseCsvRows(input.buffer.toString('utf8'), forcedDelim);
      const sheetName = input.fileName.replace(/\.(csv|tsv)$/i, '') || 'Sheet1';
      return {
        kind: 'sheet',
        source: input.source,
        pathOrId: input.pathOrId,
        name: input.fileName,
        mimeType,
        sheets: [buildSheetTabFromMatrix(sheetName, matrix)],
      };
    }

    const workbook = XLSX.read(input.buffer, { type: 'buffer' });
    const sheets: SheetViewerTab[] = workbook.SheetNames.map((sheetName) => {
      const ws = workbook.Sheets[sheetName];
      const matrix = ws
        ? (XLSX.utils.sheet_to_json(ws, {
            header: 1,
            defval: '',
            raw: false,
            blankrows: true,
          }) as unknown[][])
        : [];
      return buildSheetTabFromMatrix(sheetName, matrix, ws);
    });
    return {
      kind: 'sheet',
      source: input.source,
      pathOrId: input.pathOrId,
      name: input.fileName,
      mimeType,
      sheets: sheets.length > 0 ? sheets : [{ name: 'Sheet1', headers: [], rows: [], totalRows: 0, truncated: false }],
    };
  }

  // Doc Viewer
  let extractedText = '';
  if (ext.endsWith('.pdf') || mimeType === 'application/pdf') {
    try {
      const parsedPdf = await extractText(new Uint8Array(input.buffer));
      extractedText = Array.isArray(parsedPdf.text)
        ? parsedPdf.text.filter(Boolean).join('\n\n')
        : String(parsedPdf.text || '');
    } catch {
      extractedText = '';
    }
  } else if (
    ext.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const parsedDocx = await mammoth.extractRawText({ buffer: input.buffer });
    extractedText = parsedDocx.value || '';
  } else if (ext.endsWith('.html') || ext.endsWith('.htm') || mimeType === 'text/html') {
    extractedText = stripHtmlToText(input.buffer.toString('utf8'));
  } else if (ext.endsWith('.json') || mimeType === 'application/json') {
    const rawJson = input.buffer.toString('utf8');
    try {
      extractedText = JSON.stringify(JSON.parse(rawJson), null, 2);
    } catch {
      extractedText = rawJson;
    }
  } else if (kind === 'doc') {
    extractedText = input.buffer.toString('utf8');
  } else {
    throw new Error(
      `Format file "${input.fileName}" belum didukung di Doc/Sheet Viewer (dukung PDF, DOCX, TXT, MD, HTML, JSON, XLSX, XLS, CSV, TSV, Google Docs/Sheets).`,
    );
  }

  const { sections, fullText, truncated } = splitTextIntoSections(extractedText);
  return {
    kind: 'doc',
    source: input.source,
    pathOrId: input.pathOrId,
    name: input.fileName,
    mimeType,
    sections,
    fullText,
    truncated,
  };
}

export interface ParsedGoogleUrl {
  kind: 'sheet' | 'doc' | 'drive';
  fileId: string;
  gid?: string;
  normalizedUrl: string;
}

export function parseGoogleUrl(rawUrl: string): ParsedGoogleUrl | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host.endsWith('google.com') &&
    !host.endsWith('googleusercontent.com')
  ) {
    return null;
  }

  const fullPath = parsed.pathname;
  const gidFromQuery = parsed.searchParams.get('gid') || undefined;
  const gidFromHash = parsed.hash.match(/gid=(\d+)/i)?.[1];
  const gid = gidFromQuery || gidFromHash;

  const sheetMatch = fullPath.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/);
  if (sheetMatch) {
    return {
      kind: 'sheet',
      fileId: sheetMatch[1],
      gid,
      normalizedUrl: parsed.toString(),
    };
  }

  const docMatch = fullPath.match(/\/document\/d\/([a-zA-Z0-9_-]{10,})/);
  if (docMatch) {
    return {
      kind: 'doc',
      fileId: docMatch[1],
      normalizedUrl: parsed.toString(),
    };
  }

  const driveFileMatch = fullPath.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (driveFileMatch) {
    return {
      kind: 'drive',
      fileId: driveFileMatch[1],
      normalizedUrl: parsed.toString(),
    };
  }

  const queryId = parsed.searchParams.get('id');
  if (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId)) {
    return {
      kind: 'drive',
      fileId: queryId,
      gid,
      normalizedUrl: parsed.toString(),
    };
  }

  return null;
}

function extractFilenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim().replace(/^"|"$/g, '');
    }
  }
  const plainMatch = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return plainMatch?.[1]?.trim() || null;
}

function looksLikeGoogleSignInHtml(contentType: string, buf: Buffer): boolean {
  const ct = contentType.toLowerCase();
  if (!ct.includes('text/html')) return false;
  const head = buf.subarray(0, 2048).toString('utf8').toLowerCase();
  return (
    head.includes('accounts.google.com') ||
    head.includes('servicelogin') ||
    head.includes('<title>google docs') ||
    head.includes('<title>google sheets') ||
    head.includes('<title>sign in') ||
    head.includes('you need access')
  );
}

export async function fetchPublicGoogleFileForViewer(rawUrl: string): Promise<FileViewerPayload> {
  const info = parseGoogleUrl(rawUrl);
  if (!info) {
    throw new Error(
      'Link tidak dikenali. Gunakan link Google Sheets (docs.google.com/spreadsheets/d/...), Google Docs, atau Google Drive.',
    );
  }

  const candidates: Array<{ url: string; fallbackName: string; fallbackMime: string }> =
    info.kind === 'sheet'
      ? [
          {
            url: `https://docs.google.com/spreadsheets/d/${info.fileId}/export?format=xlsx`,
            fallbackName: `Google Sheet (${info.fileId.slice(0, 8)}).xlsx`,
            fallbackMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
          {
            url: `https://docs.google.com/spreadsheets/d/${info.fileId}/export?format=csv${info.gid ? `&gid=${encodeURIComponent(info.gid)}` : ''}`,
            fallbackName: `Google Sheet (${info.fileId.slice(0, 8)}).csv`,
            fallbackMime: 'text/csv',
          },
        ]
      : info.kind === 'doc'
        ? [
            {
              url: `https://docs.google.com/document/d/${info.fileId}/export?format=docx`,
              fallbackName: `Google Doc (${info.fileId.slice(0, 8)}).docx`,
              fallbackMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            },
            {
              url: `https://docs.google.com/document/d/${info.fileId}/export?format=txt`,
              fallbackName: `Google Doc (${info.fileId.slice(0, 8)}).txt`,
              fallbackMime: 'text/plain',
            },
          ]
        : [
            {
              url: `https://drive.google.com/uc?export=download&id=${info.fileId}`,
              fallbackName: `Google Drive (${info.fileId.slice(0, 8)})`,
              fallbackMime: 'application/octet-stream',
            },
          ];

  let sawPrivateHint = false;
  let lastError = '';

  for (const candidate of candidates) {
    try {
      const resp = await fetch(candidate.url, {
        redirect: 'follow',
        headers: {
          'User-Agent': 'WA-Gemini-Viewer/1.0',
        },
      });
      if (resp.status === 401 || resp.status === 403) {
        sawPrivateHint = true;
        continue;
      }
      if (!resp.ok) {
        lastError = `HTTP ${resp.status}`;
        continue;
      }

      const contentType = resp.headers.get('content-type') || candidate.fallbackMime;
      const arr = await resp.arrayBuffer();
      const buffer = Buffer.from(arr);

      if (looksLikeGoogleSignInHtml(contentType, buffer)) {
        sawPrivateHint = true;
        continue;
      }
      if (buffer.byteLength === 0) {
        lastError = 'File kosong.';
        continue;
      }

      const fileName =
        extractFilenameFromDisposition(resp.headers.get('content-disposition')) ||
        candidate.fallbackName;
      const mimeType =
        contentType.split(';')[0].trim() === 'application/octet-stream'
          ? candidate.fallbackMime
          : contentType.split(';')[0].trim() || candidate.fallbackMime;

      const payload = await parseFileForViewer({
        buffer,
        fileName,
        mimeType,
        source: 'drive',
        pathOrId: info.fileId,
      });
      return {
        ...payload,
        name: fileName.replace(/\.(xlsx|csv|docx|txt)$/i, '') || fileName,
        mimeType: info.kind === 'sheet' ? GOOGLE_SHEET_MIME : info.kind === 'doc' ? GOOGLE_DOC_MIME : payload.mimeType,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (sawPrivateHint) {
    throw new Error(
      'Google Sheet/Docs ini bersifat Private. Silakan login Google Drive di tab Lampiran → Google Drive, atau ubah akses link menjadi "Siapa saja yang memiliki link dapat melihat".',
    );
  }
  throw new Error(
    `Gagal membuka link Google Sheet/Docs${lastError ? ` (${lastError})` : ''}. Pastikan link valid dan dapat diakses.`,
  );
}
