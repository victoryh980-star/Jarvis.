import { describe, expect, it } from 'vitest';
import {
  clearCallHistory,
  dequeueMessage,
  enqueueMessage,
  recordCall,
  sanitizeOffline,
} from '@/lib/offline';
import type { OutgoingCall } from '@/lib/types';

const EMPTY = { queue: [], calls: [] };

describe('sanitizeOffline', () => {
  it('returns an empty state for bad input', () => {
    expect(sanitizeOffline(null)).toEqual(EMPTY);
    expect(sanitizeOffline({ queue: 'x', calls: {} })).toEqual(EMPTY);
  });

  it('keeps valid queued messages and calls, dropping malformed entries', () => {
    const dirty = {
      queue: ['hello', 5, '  ', 'world'],
      calls: [
        { id: 'c1', number: '9876543210', contactName: 'Daniel', startedAt: 10 },
        { id: 'c2', number: '1234' },
        null,
      ],
    };
    expect(sanitizeOffline(dirty)).toEqual({
      queue: ['hello', 'world'],
      calls: [{ id: 'c1', number: '9876543210', contactName: 'Daniel', startedAt: 10 }],
    });
  });
});

describe('offline message queue', () => {
  it('enqueues trimmed messages and ignores blanks', () => {
    const next = enqueueMessage(EMPTY, '  run status  ');
    expect(next.queue).toEqual(['run status']);
    expect(enqueueMessage(next, '   ')).toBe(next);
  });

  it('dequeues FIFO and reports an empty queue', () => {
    const queued = enqueueMessage(enqueueMessage(EMPTY, 'first'), 'second');
    const first = dequeueMessage(queued);
    expect(first.message).toBe('first');
    expect(first.state.queue).toEqual(['second']);
    const second = dequeueMessage(first.state);
    expect(second.message).toBe('second');
    expect(second.state.queue).toEqual([]);
    expect(dequeueMessage(second.state).message).toBeNull();
  });
});

describe('call history', () => {
  const call: OutgoingCall = { id: 'call_1', number: '9876543210', contactName: 'Daniel', startedAt: 1_000 };

  it('prepends a call and ignores an immediate duplicate', () => {
    const recorded = recordCall(EMPTY, call, 2_000);
    expect(recorded.calls).toHaveLength(1);
    expect(recordCall(recorded, { ...call, id: 'call_2' }, 5_000)).toEqual(recorded);
    expect(recordCall(recorded, { ...call, id: 'call_3' }, 60_000).calls).toHaveLength(2);
  });

  it('clears history', () => {
    expect(clearCallHistory(recordCall(EMPTY, call, 2_000)).calls).toEqual([]);
  });
});
