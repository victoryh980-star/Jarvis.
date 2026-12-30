import { describe, expect, it } from 'vitest';
import { FALLBACK_REPLY, formatClock, humanizeDuration, parseDuration, respond } from '@/lib/engine';
import type { EngineContext } from '@/lib/types';

const NOW = new Date('2026-12-30T10:15:00Z');

function ctx(overrides: Partial<EngineContext> = {}): EngineContext {
  return { now: NOW, timezone: 'UTC', notes: [], memories: {}, timers: [], ...overrides };
}

describe('parseDuration', () => {
  it('parses numeric and worded durations', () => {
    expect(parseDuration('5 minutes')).toEqual({ seconds: 300, label: '5 minutes' });
    expect(parseDuration('for an hour')).toEqual({ seconds: 3600, label: '1 hour' });
    expect(parseDuration('1 minute 30 seconds')).toEqual({ seconds: 90, label: '1m 30s' });
  });

  it('returns null for nonsense or zero', () => {
    expect(parseDuration('soon')).toBeNull();
    expect(parseDuration('0 minutes')).toBeNull();
  });
});

describe('formatClock', () => {
  it('formats a date in a target timezone', () => {
    const clock = formatClock(NOW, 'Asia/Kolkata');
    expect(clock.time).toContain('3:45');
    expect(clock.weekday).toBe('Wednesday');
    expect(clock.date).toBe('30 December 2026');
  });
});

describe('humanizeDuration', () => {
  it('formats seconds, minutes and hours', () => {
    expect(humanizeDuration(45)).toBe('45 seconds');
    expect(humanizeDuration(90)).toBe('1m 30s');
    expect(humanizeDuration(3900)).toBe('1h 5m');
  });
});

describe('respond — conversational basics', () => {
  it('greets with the current time', () => {
    const reply = respond('Hello Jarvis', ctx());
    expect(reply.reply).toMatch(/good to hear you/i);
    expect(reply.reply).toContain('10:15');
  });

  it('answers the time and the date', () => {
    expect(respond('what time is it', ctx()).reply).toBe('It is 10:15 am, sir.');
    expect(respond('what is the date today', ctx()).reply).toContain('Wednesday, 30 December 2026');
  });

  it('solves arithmetic requests', () => {
    expect(respond('what is 12 * (7 + 3)', ctx()).reply).toBe('That comes to 120, sir.');
  });

  it('returns the fallback for unknown requests', () => {
    const result = respond('explain the philately of Narnia', ctx());
    expect(result.reply).toBe(FALLBACK_REPLY);
    expect(result.action).toEqual({ type: 'none' });
  });
});

describe('respond — timers', () => {
  it('creates a timer action', () => {
    const result = respond('set a timer for 5 minutes', ctx());
    expect(result.action).toEqual({ type: 'start_timer', label: '5 minutes', seconds: 300 });
    expect(result.reply).toContain('Timer set for 5 minutes');
  });

  it('handles remind-me phrasing', () => {
    const result = respond('remind me in 10 seconds', ctx());
    expect(result.action).toEqual({ type: 'start_timer', label: '10 seconds', seconds: 10 });
  });

  it('cancels timers and lists active ones', () => {
    expect(respond('cancel all timers', ctx()).action).toEqual({ type: 'cancel_timers' });
    const listed = respond('any timers active', ctx({ timers: [{ id: 't1', label: '5 minutes', endsAt: NOW.getTime() + 120_000 }] }));
    expect(listed.reply).toContain('1 active timer');
    expect(listed.reply).toContain('2 minutes remaining');
  });
});

describe('respond — notes', () => {
  it('adds a note by voice', () => {
    expect(respond('note: call the bank', ctx()).action).toEqual({ type: 'add_note', text: 'call the bank' });
    expect(respond('take a note buy milk', ctx()).action).toEqual({ type: 'add_note', text: 'buy milk' });
  });

  it('lists and deletes notes', () => {
    const notes = [{ id: 'n1', text: 'first', createdAt: 0 }, { id: 'n2', text: 'second', createdAt: 0 }];
    const listed = respond('show my notes', ctx({ notes }));
    expect(listed.reply).toContain('You have 2 notes');
    expect(listed.reply).toContain('1. first');
    expect(respond('delete note 2', ctx({ notes })).action).toEqual({ type: 'delete_note', index: 1 });
    expect(respond('delete note 9', ctx({ notes })).action).toEqual({ type: 'none' });
  });
});

describe('respond — memory', () => {
  it('remembers key/value facts', () => {
    const result = respond('remember my designation is Chief Engineer', ctx());
    expect(result.action).toEqual({ type: 'remember', key: 'designation', value: 'Chief Engineer' });
  });

  it('recalls stored facts', () => {
    const result = respond('what is my designation', ctx({ memories: { designation: 'Chief Engineer' } }));
    expect(result.reply).toBe('Your designation is Chief Engineer, sir.');
  });

  it('forgets a stored key', () => {
    const result = respond('forget my designation', ctx({ memories: { designation: 'Chief Engineer' } }));
    expect(result.action).toEqual({ type: 'forget', key: 'designation' });
  });
});

describe('respond — weather intent', () => {
  it('resolves a city from trailing preposition', () => {
    expect(respond('what is the weather in London', ctx()).action).toEqual({ type: 'fetch_weather', city: 'London' });
  });

  it('asks for a city when none is provided', () => {
    const result = respond('what is the weather', ctx());
    expect(result.action).toEqual({ type: 'none' });
    expect(result.reply).toMatch(/which city/i);
  });
});

describe('respond — contacts', () => {
  it('saves a contact by name and number', () => {
    const result = respond('save Daniel as 9876543210', ctx());
    expect(result.action).toEqual({ type: 'add_contact', name: 'Daniel', number: '9876543210' });
    expect(result.reply).toContain('98765 43210');
  });

  it('saves a contact in reverse order', () => {
    expect(respond('save +91 98765 43210 as Priya', ctx()).action).toEqual({
      type: 'add_contact',
      name: 'Priya',
      number: '+919876543210',
    });
  });

  it('rejects a malformed number', () => {
    const result = respond('save Daniel as 12345', ctx());
    expect(result.action).toEqual({ type: 'none' });
    expect(result.reply).toMatch(/does not look right/i);
  });
});

describe('respond — calls', () => {
  const contacts = [{ id: 'c1', name: 'Daniel', number: '9876543210' }];

  it('dials a saved contact by name', () => {
    const result = respond('call Daniel', ctx({ contacts }));
    expect(result.action).toEqual({ type: 'start_call', target: 'Daniel', number: '9876543210', contactName: 'Daniel' });
    expect(result.reply).toContain('Calling Daniel');
  });

  it('dials a raw phone number', () => {
    const result = respond('dial +91 90000 11111', ctx({ contacts }));
    expect(result.action).toEqual({ type: 'start_call', target: '+91 90000 11111', number: '+919000011111', contactName: '' });
  });

  it('asks for a number when the contact is unknown', () => {
    const result = respond('call Ritik', ctx({ contacts }));
    expect(result.action).toEqual({ type: 'none' });
    expect(result.reply).toMatch(/do not have a number/i);
  });
});

describe('respond — messages', () => {
  const contacts = [{ id: 'c1', name: 'Daniel', number: '9876543210' }];

  it('drafts a text to a contact', () => {
    const result = respond('send a text to Daniel saying I am running late', ctx({ contacts }));
    expect(result.action).toEqual({
      type: 'compose_message',
      channel: 'sms',
      target: 'Daniel',
      number: '9876543210',
      text: 'I am running late',
    });
  });

  it('drafts a WhatsApp message to a raw number', () => {
    const result = respond('send a whatsapp to +91 90000 11111 saying hello there', ctx({ contacts }));
    expect(result.action).toEqual({
      type: 'compose_message',
      channel: 'whatsapp',
      target: '+91 90000 11111',
      number: '+919000011111',
      text: 'hello there',
    });
  });

  it('explains the expected phrasing for an incomplete message', () => {
    const result = respond('send a text to Daniel', ctx({ contacts }));
    expect(result.action).toEqual({ type: 'none' });
    expect(result.reply).toMatch(/Try:/i);
  });
});
