import { describe, expect, it } from 'vitest';
import {
  buildSmsUrl,
  buildTelUrl,
  buildWhatsAppUrl,
  formatPhone,
  isPhoneLike,
  isValidPhone,
  normalizePhone,
  resolveTarget,
} from '@/lib/contacts';
import type { Contact } from '@/lib/types';

const CONTACTS: Contact[] = [
  { id: 'c1', name: 'Daniel', number: '9876543210' },
  { id: 'c2', name: 'Priya Sharma', number: '+919812345678' },
];

describe('normalizePhone', () => {
  it('strips formatting and keeps a leading plus', () => {
    expect(normalizePhone('+91 98765 43210')).toBe('+919876543210');
    expect(normalizePhone('(987) 654-3210')).toBe('9876543210');
    expect(normalizePhone('98765 abc 43210')).toBe('9876543210');
    expect(normalizePhone('abc')).toBe('');
  });
});

describe('isValidPhone', () => {
  it('accepts 7–16 digits and rejects short input', () => {
    expect(isValidPhone('9876543210')).toBe(true);
    expect(isValidPhone('+91 98765 43210')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
    expect(isValidPhone('')).toBe(false);
  });
});

describe('isPhoneLike', () => {
  it('detects numeric strings but not names', () => {
    expect(isPhoneLike('9876543210')).toBe(true);
    expect(isPhoneLike('+91 98765 43210')).toBe(true);
    expect(isPhoneLike('Daniel')).toBe(false);
  });
});

describe('formatPhone', () => {
  it('pretty-prints Indian numbers', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
    expect(formatPhone('9876543210')).toBe('98765 43210');
    expect(formatPhone('+442079460958')).toBe('+442079460958');
  });
});

describe('resolveTarget', () => {
  it('matches a contact by name', () => {
    expect(resolveTarget('Daniel', CONTACTS)).toEqual({ name: 'Daniel', number: '9876543210', matched: true });
  });

  it('matches a partial contact name', () => {
    expect(resolveTarget('Priya', CONTACTS)).toEqual({ name: 'Priya Sharma', number: '+919812345678', matched: true });
  });

  it('accepts a raw phone number', () => {
    expect(resolveTarget('+91 90000 11111', CONTACTS)).toEqual({ name: '', number: '+919000011111', matched: true });
  });

  it('resolves a saved number back to the contact', () => {
    expect(resolveTarget('9876543210', CONTACTS)).toEqual({ name: 'Daniel', number: '9876543210', matched: true });
  });

  it('returns an unmatched name when nothing lines up', () => {
    expect(resolveTarget('Ritik', CONTACTS)).toEqual({ name: 'Ritik', number: '', matched: false });
  });

  it('rejects a malformed number', () => {
    expect(resolveTarget('12345', CONTACTS).number).toBe('');
  });
});

describe('deep-link builders', () => {
  it('builds tel, sms and WhatsApp URLs', () => {
    expect(buildTelUrl('+91 98765 43210')).toBe('tel:+919876543210');
    expect(buildSmsUrl('9876543210', 'On my way')).toBe('sms:9876543210?body=On%20my%20way');
    expect(buildWhatsAppUrl('+91 98765 43210', 'Hi')).toBe('https://wa.me/919876543210?text=Hi');
  });
});
