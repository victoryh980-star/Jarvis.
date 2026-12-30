import type { OutgoingCall } from './types';

export type { OutgoingCall };

export interface OfflineState {
  queue: string[];
  calls: OutgoingCall[];
}

export const OFFLINE_KEY = 'jarvis.offline.v1';
export const EMPTY_OFFLINE: OfflineState = { queue: [], calls: [] };

const MAX_QUEUE = 50;
const MAX_CALLS = 30;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeOffline(value: unknown): OfflineState {
  if (!isRecord(value)) return { queue: [], calls: [] };
  const queue = Array.isArray(value.queue)
    ? value.queue.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(-MAX_QUEUE)
    : [];
  const calls = Array.isArray(value.calls)
    ? value.calls
        .filter(
          (c): c is Record<string, unknown> =>
            isRecord(c) && typeof c.id === 'string' && typeof c.number === 'string' && typeof c.startedAt === 'number',
        )
        .slice(-MAX_CALLS)
        .map((c) => ({
          id: String(c.id),
          number: String(c.number),
          contactName: typeof c.contactName === 'string' ? c.contactName : String(c.number),
          startedAt: Number(c.startedAt),
        }))
    : [];
  return { queue, calls };
}

export function loadOffline(): OfflineState {
  if (typeof window === 'undefined') return { queue: [], calls: [] };
  try {
    const raw = window.localStorage.getItem(OFFLINE_KEY);
    return raw ? sanitizeOffline(JSON.parse(raw)) : { queue: [], calls: [] };
  } catch {
    return { queue: [], calls: [] };
  }
}

export function saveOffline(state: OfflineState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function enqueueMessage(state: OfflineState, text: string): OfflineState {
  const trimmed = text.trim();
  if (!trimmed) return state;
  return { ...state, queue: [...state.queue, trimmed].slice(-MAX_QUEUE) };
}

export function dequeueMessage(state: OfflineState): { state: OfflineState; message: string | null } {
  if (state.queue.length === 0) return { state, message: null };
  const [message, ...rest] = state.queue;
  return { state: { ...state, queue: rest }, message };
}

export function recordCall(state: OfflineState, call: OutgoingCall, now = Date.now()): OfflineState {
  const existing = state.calls.length ? state.calls[0] : null;
  if (existing && existing.number === call.number && now - call.startedAt < 30_000) return state;
  return { ...state, calls: [call, ...state.calls].slice(0, MAX_CALLS) };
}

export function clearCallHistory(state: OfflineState): OfflineState {
  return { ...state, calls: [] };
}
