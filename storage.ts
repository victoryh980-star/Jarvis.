import type { AssistantState, Contact, EngineAction, EngineContext, Note, Timer } from './types';

export const STATE_KEY = 'jarvis.state.v1';
export const CHAT_KEY = 'jarvis.chat.v1';
export const SETTINGS_KEY = 'jarvis.settings.v1';

export const EMPTY_STATE: AssistantState = { notes: [], memories: {}, timers: [], contacts: [] };

export interface Settings {
  timezone: string;
  voiceEnabled: boolean;
  voiceName: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  timezone: 'UTC',
  voiceEnabled: true,
  voiceName: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeState(value: unknown): AssistantState {
  if (!isRecord(value)) return { notes: [], memories: {}, timers: [], contacts: [] };
  const notes: Note[] = Array.isArray(value.notes)
    ? value.notes
        .filter((n): n is Record<string, unknown> => isRecord(n) && typeof n.text === 'string' && typeof n.id === 'string')
        .map((n) => ({ id: String(n.id), text: String(n.text), createdAt: Number(n.createdAt) || 0 }))
    : [];
  const memories: Record<string, string> = {};
  if (isRecord(value.memories)) {
    for (const [key, val] of Object.entries(value.memories)) {
      if (typeof val === 'string') memories[key] = val;
    }
  }
  const timers: Timer[] = Array.isArray(value.timers)
    ? value.timers
        .filter((t): t is Record<string, unknown> => isRecord(t) && typeof t.id === 'string' && typeof t.endsAt === 'number')
        .map((t) => ({ id: String(t.id), label: String(t.label ?? 'Timer'), endsAt: Number(t.endsAt) }))
    : [];
  const contacts: Contact[] = Array.isArray(value.contacts)
    ? value.contacts
        .filter((c): c is Record<string, unknown> => isRecord(c) && typeof c.name === 'string' && typeof c.number === 'string')
        .map((c) => ({ id: String(c.id ?? makeId('contact')), name: String(c.name), number: String(c.number) }))
    : [];
  return { notes, memories, timers, contacts };
}

export function sanitizeSettings(value: unknown): Settings {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS };
  return {
    timezone: typeof value.timezone === 'string' && value.timezone ? value.timezone : DEFAULT_SETTINGS.timezone,
    voiceEnabled: typeof value.voiceEnabled === 'boolean' ? value.voiceEnabled : DEFAULT_SETTINGS.voiceEnabled,
    voiceName: typeof value.voiceName === 'string' ? value.voiceName : null,
  };
}

export function loadState(): AssistantState {
  if (typeof window === 'undefined') return { notes: [], memories: {}, timers: [], contacts: [] };
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    return raw ? sanitizeState(JSON.parse(raw)) : { notes: [], memories: {}, timers: [], contacts: [] };
  } catch {
    return { notes: [], memories: {}, timers: [], contacts: [] };
  }
}

export function saveState(state: AssistantState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* storage may be disabled */
  }
}

export function loadSettings(): Settings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    return raw ? sanitizeSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

let idCounter = 0;
function makeId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function applyAction(state: AssistantState, action: EngineAction, now = Date.now()): AssistantState {
  switch (action.type) {
    case 'add_note':
      return { ...state, notes: [...state.notes, { id: makeId('note'), text: action.text, createdAt: now }] };
    case 'delete_note':
      return { ...state, notes: state.notes.filter((_, index) => index !== action.index) };
    case 'clear_notes':
      return { ...state, notes: [] };
    case 'remember':
      return { ...state, memories: { ...state.memories, [action.key]: action.value } };
    case 'forget': {
      const next = { ...state.memories };
      delete next[action.key];
      return { ...state, memories: next };
    }
    case 'forget_all':
      return { ...state, memories: {} };
    case 'start_timer':
      return {
        ...state,
        timers: [...state.timers, { id: makeId('timer'), label: action.label, endsAt: now + action.seconds * 1000 }],
      };
    case 'cancel_timers':
      return { ...state, timers: [] };
    case 'add_contact': {
      const existingIndex = state.contacts.findIndex(
        (c) => c.name.toLowerCase() === action.name.toLowerCase() || c.number === action.number,
      );
      if (existingIndex >= 0) {
        const contacts = state.contacts.map((c, index) =>
          index === existingIndex ? { ...c, name: action.name, number: action.number } : c,
        );
        return { ...state, contacts };
      }
      return {
        ...state,
        contacts: [...state.contacts, { id: makeId('contact'), name: action.name, number: action.number }],
      };
    }
    default:
      return state;
  }
}

export function buildContext(state: AssistantState, timezone: string, now = new Date()): EngineContext {
  return {
    now,
    timezone,
    notes: state.notes,
    memories: state.memories,
    timers: state.timers,
    contacts: state.contacts,
  };
}

export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
