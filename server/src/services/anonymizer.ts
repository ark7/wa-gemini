import type { AnonymizedTurn, ChatMessage } from '../types.js';

const STOP_NAME_WORDS = new Set([
  'kak',
  'kakak',
  'mas',
  'mbak',
  'mba',
  'pak',
  'bapak',
  'ibu',
  'bu',
  'bang',
  'om',
  'tante',
  'sis',
  'bro',
  'gan',
  'min',
  'admin',
  'cs',
  'customer',
  'client',
  'user',
  'guest',
  'tamu',
  'toko',
  'shop',
  'store',
  'official',
  'sales',
  'yang',
  'dan',
  'dari',
  'untuk',
  'dengan',
  'saya',
  'anda',
  'kami',
  'kita',
]);

export interface AnonymizeResult {
  turns: AnonymizedTurn[];
  redactionCount: number;
  redactedSummary: {
    names: number;
    phones: number;
    emails: number;
    accounts: number;
    custom: number;
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function anonymizeMessages(input: {
  messages: Array<Pick<ChatMessage, 'sender' | 'content'>>;
  customerName?: string;
  customerPhone?: string;
  extraNames?: string[];
  extraPhones?: string[];
  extraRedactTerms?: string[];
}): AnonymizeResult {
  const summary = { names: 0, phones: 0, emails: 0, accounts: 0, custom: 0 };

  const nameTokens = new Set<string>();
  const collectName = (rawName: string) => {
    const full = rawName.trim();
    if (!full) return;
    if (full.length >= 3 && !/^\+?\d+$/.test(full)) {
      nameTokens.add(full);
    }
    for (const part of full.split(/[\s,._\-/]+/)) {
      const cleaned = part.trim();
      if (
        cleaned.length >= 3 &&
        !/^\d+$/.test(cleaned) &&
        !STOP_NAME_WORDS.has(cleaned.toLowerCase())
      ) {
        nameTokens.add(cleaned);
      }
    }
  };
  if (input.customerName) collectName(input.customerName);
  for (const extraName of input.extraNames || []) {
    collectName(extraName);
  }

  // Sort longer tokens first so full name matches before partial first name
  const sortedNameTokens = [...nameTokens].sort((a, b) => b.length - a.length);

  const phoneVariants = new Set<string>();
  const collectPhone = (rawPhone: string) => {
    const phoneDigits = rawPhone.replace(/\D/g, '');
    if (phoneDigits.length < 8) return;
    phoneVariants.add(phoneDigits);
    if (phoneDigits.startsWith('62')) {
      phoneVariants.add(`0${phoneDigits.slice(2)}`);
      phoneVariants.add(`+62${phoneDigits.slice(2)}`);
    } else if (phoneDigits.startsWith('0')) {
      phoneVariants.add(`62${phoneDigits.slice(1)}`);
      phoneVariants.add(`+62${phoneDigits.slice(1)}`);
    }
  };
  if (input.customerPhone) collectPhone(input.customerPhone);
  for (const extraPhone of input.extraPhones || []) {
    collectPhone(extraPhone);
  }

  const customTerms = (input.extraRedactTerms || [])
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);

  const redactText = (raw: string): string => {
    let text = raw;

    // 1. Emails
    text = text.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
      summary.emails += 1;
      return '[EMAIL]';
    });

    // 2. Known customer phone variants
    for (const pv of phoneVariants) {
      const rx = new RegExp(escapeRegExp(pv), 'g');
      text = text.replace(rx, () => {
        summary.phones += 1;
        return '[NO_HP]';
      });
    }

    // 3. Generic phone numbers (+62 / 628 / 08 with optional spaces/dashes)
    text = text.replace(/(?:\+?62|0)[\s-]?8[1-9][0-9\s-]{6,12}/g, () => {
      summary.phones += 1;
      return '[NO_HP]';
    });

    // 4. Bank account / long numeric IDs (10-18 digits)
    text = text.replace(/\b\d{10,18}\b/g, () => {
      summary.accounts += 1;
      return '[NO_REKENING]';
    });

    // 5. Real customer name & tokens
    for (const token of sortedNameTokens) {
      const rx = new RegExp(`\\b${escapeRegExp(token)}\\b`, 'gi');
      text = text.replace(rx, () => {
        summary.names += 1;
        return '[NAMA_CUSTOMER]';
      });
    }

    // 6. Extra custom terms specified by supervisor
    for (const term of customTerms) {
      const rx = new RegExp(escapeRegExp(term), 'gi');
      text = text.replace(rx, () => {
        summary.custom += 1;
        return '[DISENSOR]';
      });
    }

    return text;
  };

  const turns: AnonymizedTurn[] = input.messages
    .filter((m) => m.content && m.content.trim().length > 0)
    .map((m) => ({
      role: m.sender === 'customer' ? 'customer' : 'agent',
      text: redactText(m.content.trim()),
    }));

  const redactionCount =
    summary.names + summary.phones + summary.emails + summary.accounts + summary.custom;

  return {
    turns,
    redactionCount,
    redactedSummary: summary,
  };
}

/**
 * Parses pasted WhatsApp export or plain "Speaker: message" transcript into anonymized turns.
 */
export function parseRawChatText(
  rawText: string,
  agentLabelHint = 'admin',
  extraRedactTerms: string[] = [],
): AnonymizeResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: Array<{ speaker: string; content: string }> = [];
  const waExportRx = /^\[?\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}[,\s]+\d{1,2}[:.]\d{2}(?::\d{2})?(?:\s?[AP]M)?\]?\s*-?\s*([^:]+):\s*(.+)$/i;
  const simpleRx = /^([A-Za-z0-9 _.-]{1,40}):\s*(.+)$/;

  for (const line of lines) {
    const waMatch = line.match(waExportRx);
    if (waMatch) {
      parsed.push({ speaker: waMatch[1].trim(), content: waMatch[2].trim() });
      continue;
    }
    const simpleMatch = line.match(simpleRx);
    if (simpleMatch) {
      parsed.push({ speaker: simpleMatch[1].trim(), content: simpleMatch[2].trim() });
      continue;
    }
    if (parsed.length > 0) {
      parsed[parsed.length - 1].content += `\n${line}`;
    } else {
      parsed.push({ speaker: 'Customer', content: line });
    }
  }

  const agentHints = new Set([
    'agent',
    'admin',
    'cs',
    'sales',
    'saya',
    'toko',
    'ai',
    'bot',
    agentLabelHint.toLowerCase(),
  ]);

  const customerSpeakerNames = new Set<string>();
  const messages: Array<{ sender: 'customer' | 'ai'; content: string }> = [];

  for (const item of parsed) {
    const low = item.speaker.toLowerCase();
    const isAgent =
      agentHints.has(low) ||
      low.includes('admin') ||
      low.includes('agent') ||
      low.includes('sales') ||
      low === 'cs';
    if (!isAgent && low !== 'customer' && low !== 'pembeli') {
      customerSpeakerNames.add(item.speaker);
    }
    messages.push({
      sender: isAgent ? 'ai' : 'customer',
      content: item.content,
    });
  }

  return anonymizeMessages({
    messages,
    customerName: [...customerSpeakerNames].join(' '),
    extraRedactTerms,
  });
}

/**
 * Scrubs saved contact PII (names, phones, companies, emails) from anonymized turns
 * so saved WhatsApp contacts can never leak into LLM AI training data.
 */
export function scrubContactPiiFromTurns(
  turns: AnonymizedTurn[],
  pii: { names: string[]; phones: string[]; extraTerms: string[] },
): AnonymizedTurn[] {
  if (!turns.length) return [];
  const mapped = turns.map((t) => ({
    sender: (t.role === 'customer' ? 'customer' : 'ai') as ChatMessage['sender'],
    content: t.text,
  }));
  return anonymizeMessages({
    messages: mapped,
    extraNames: pii.names,
    extraPhones: pii.phones,
    extraRedactTerms: pii.extraTerms,
  }).turns;
}
