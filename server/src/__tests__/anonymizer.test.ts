import { describe, expect, it } from 'vitest';
import { anonymizeMessages, parseRawChatText } from '../services/anonymizer.js';

describe('Anonymizer Service', () => {
  it('redacts real customer name, phone numbers, emails, bank accounts, and custom terms', () => {
    const result = anonymizeMessages({
      messages: [
        {
          sender: 'customer',
          content:
            'Halo min, saya Budi Santoso. Nomor saya 081234567890, email budi.santoso@gmail.com. Nanti Budi transfer dari rek 123456789012 ya ke alamat Jalan Sudirman.',
        },
        {
          sender: 'ai',
          content: 'Siap Kak Budi! Silakan konfirmasi jika sudah transfer ya.',
        },
      ],
      customerName: 'Budi Santoso',
      customerPhone: '6281234567890',
      extraRedactTerms: ['Jalan Sudirman'],
    });

    expect(result.turns).toHaveLength(2);
    expect(result.turns[0].role).toBe('customer');
    expect(result.turns[1].role).toBe('agent');

    const joined = result.turns.map((t) => t.text).join(' ');
    expect(joined).not.toMatch(/Budi/i);
    expect(joined).not.toMatch(/Santoso/i);
    expect(joined).not.toContain('081234567890');
    expect(joined).not.toContain('budi.santoso@gmail.com');
    expect(joined).not.toContain('123456789012');
    expect(joined).not.toContain('Jalan Sudirman');

    expect(joined).toContain('[NAMA_CUSTOMER]');
    expect(joined).toContain('[NO_HP]');
    expect(joined).toContain('[EMAIL]');
    expect(joined).toContain('[NO_REKENING]');
    expect(joined).toContain('[DISENSOR]');
    expect(result.redactionCount).toBeGreaterThanOrEqual(6);
  });

  it('parses raw WhatsApp export text and strips original speaker names', () => {
    const raw = `[30/11/26 10:15] Siti Aminah: Halo kak mau tanya paket pro
[30/11/26 10:16] Admin Toko: Halo Kak Siti Aminah, paket pro Rp 599rb per bulan ya!`;
    const res = parseRawChatText(raw);
    expect(res.turns).toHaveLength(2);
    expect(res.turns[0].role).toBe('customer');
    expect(res.turns[1].role).toBe('agent');
    expect(res.turns[1].text).not.toContain('Siti');
    expect(res.turns[1].text).toContain('[NAMA_CUSTOMER]');
  });
});
