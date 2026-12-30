import type { Contact } from './types';

/** Strip everything except digits and a leading plus. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return '';
  return plus ? `+${digits}` : digits;
}

export function isValidPhone(raw: string): boolean {
  const normalized = normalizePhone(raw);
  return normalized.length >= 7 && normalized.length <= 16;
}

export function isPhoneLike(raw: string): boolean {
  return /^[+()\d][\d\s().-]{5,}$/.test(raw.trim());
}

/** Pretty-print Indian numbers as +91 98765 43210; leave others grouped. */
export function formatPhone(raw: string): string {
  const normalized = normalizePhone(raw);
  const digits = normalized.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return normalized;
}

export interface ResolvedTarget {
  name: string;
  number: string;
  matched: boolean;
}

/** Match a spoken name/number against the saved contact list. */
export function resolveTarget(raw: string, contacts: readonly Contact[]): ResolvedTarget {
  const cleaned = raw.trim().replace(/^\s*(?:to|the|my)\s+/i, '').replace(/\s+(?:please|now|right away)$/i, '').trim();
  if (!cleaned) return { name: '', number: '', matched: false };

  if (isPhoneLike(cleaned)) {
    const number = normalizePhone(cleaned);
    const known = contacts.find((c) => normalizePhone(c.number) === number);
    if (known) return { name: known.name, number: known.number, matched: true };
    if (isValidPhone(cleaned)) return { name: '', number, matched: true };
    return { name: '', number: '', matched: false };
  }

  const lowered = cleaned.toLowerCase();
  const exact = contacts.find((c) => c.name.toLowerCase() === lowered);
  if (exact) return { name: exact.name, number: exact.number, matched: true };
  const partial = contacts.find(
    (c) => c.name.toLowerCase().includes(lowered) || lowered.includes(c.name.toLowerCase()),
  );
  if (partial) return { name: partial.name, number: partial.number, matched: true };
  return { name: cleaned, number: '', matched: false };
}

export function buildTelUrl(number: string): string {
  const normalized = normalizePhone(number);
  return `tel:${normalized}`;
}

export function buildSmsUrl(number: string, text: string): string {
  return `sms:${normalizePhone(number)}?body=${encodeURIComponent(text)}`;
}

export function buildWhatsAppUrl(number: string, text: string): string {
  const normalized = normalizePhone(number).replace(/^\+/, '');
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}
