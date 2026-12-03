export function isLidJid(jid?: string | null): boolean {
  return Boolean(jid && jid.trim().endsWith('@lid'));
}

export function normalizeIndonesianWaNumber(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8') && digits.length >= 8 && digits.length <= 13) {
    digits = `62${digits}`;
  }
  return digits;
}

export function isValidIndonesianWaNumber(digits: string): boolean {
  return digits.startsWith('62') && digits.length >= 10 && digits.length <= 15;
}

export function formatIndonesianPhone(
  phone: string | null | undefined,
  jid?: string | null,
): string {
  const digits = normalizeIndonesianWaNumber(phone || '');
  if (isLidJid(jid) && !isValidIndonesianWaNumber(digits)) {
    return 'ID WhatsApp (LID)';
  }
  if (!digits) {
    return '-';
  }
  if (digits.startsWith('62')) {
    const rest = digits.slice(2);
    if (!rest) return '+62';
    if (rest.length <= 3) return `+62 ${rest}`;
    if (rest.length <= 7) return `+62 ${rest.slice(0, 3)}-${rest.slice(3)}`;
    if (rest.length <= 11) return `+62 ${rest.slice(0, 3)}-${rest.slice(3, 7)}-${rest.slice(7)}`;
    return `+62 ${rest.slice(0, 3)}-${rest.slice(3, 7)}-${rest.slice(7, 11)}-${rest.slice(11)}`;
  }
  return `+${digits}`;
}

export function hasReadableDisplayName(
  name: string | null | undefined,
  phone?: string | null,
): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return false;
  if (phone && trimmed === phone.trim()) return false;
  return !/^\+?[\d\s\-()]+$/.test(trimmed);
}

export function formatConversationDisplayName(
  name: string | null | undefined,
  phone: string | null | undefined,
  jid?: string | null,
): string {
  if (hasReadableDisplayName(name, phone)) {
    return name!.trim();
  }

  const digits = normalizeIndonesianWaNumber(phone || '');
  if (isLidJid(jid) && !isValidIndonesianWaNumber(digits)) {
    const rawId = (phone || jid?.split('@')[0] || '').trim();
    const suffix = rawId.slice(-4) || 'WA';
    return `Pengguna WhatsApp (${suffix})`;
  }

  return formatIndonesianPhone(phone || name, jid);
}

