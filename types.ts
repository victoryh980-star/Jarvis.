export type Role = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: Role;
  text: string;
  at: number;
  source?: 'engine' | 'llm' | 'system';
}

export interface Note {
  id: string;
  text: string;
  createdAt: number;
}

export interface Timer {
  id: string;
  label: string;
  endsAt: number;
}

export interface OutgoingCall {
  id: string;
  number: string;
  contactName: string;
  startedAt: number;
}

export interface Contact {
  id: string;
  name: string;
  number: string;
}

export interface AssistantState {
  notes: Note[];
  memories: Record<string, string>;
  timers: Timer[];
  contacts: Contact[];
}

export type EngineAction =
  | { type: 'none' }
  | { type: 'add_note'; text: string }
  | { type: 'delete_note'; index: number }
  | { type: 'clear_notes' }
  | { type: 'remember'; key: string; value: string }
  | { type: 'forget'; key: string }
  | { type: 'forget_all' }
  | { type: 'start_timer'; label: string; seconds: number }
  | { type: 'cancel_timers' }
  | { type: 'fetch_weather'; city: string }
  | { type: 'start_call'; target: string; number: string; contactName: string }
  | { type: 'compose_message'; channel: 'sms' | 'whatsapp'; target: string; number: string; text: string }
  | { type: 'add_contact'; name: string; number: string };

export interface EngineContext {
  now: Date;
  timezone: string;
  notes: Note[];
  memories: Record<string, string>;
  timers: Timer[];
  contacts?: Contact[];
}

export interface EngineResult {
  reply: string;
  action: EngineAction;
}

export interface ChatRequestBody {
  message: string;
  history: { role: Role; text: string }[];
  context: {
    timezone: string;
    notes: Note[];
    memories: Record<string, string>;
    timers: Timer[];
    contacts?: Contact[];
  };
}

export interface ChatResponseBody {
  reply: string;
  source: 'engine' | 'llm';
  action: EngineAction;
}
