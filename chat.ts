import { FALLBACK_REPLY, respond } from './engine';
import { callLlm, type LlmConfig } from './llm';
import type { ChatRequestBody, ChatResponseBody } from './types';

export function validateChatBody(payload: unknown): { ok: true; body: ChatRequestBody } | { ok: false; error: string } {
  if (typeof payload !== 'object' || payload === null) return { ok: false, error: 'Body must be a JSON object.' };
  const record = payload as Record<string, unknown>;
  const message = typeof record.message === 'string' ? record.message.trim() : '';
  if (!message) return { ok: false, error: 'Message is required.' };
  if (message.length > 4000) return { ok: false, error: 'Message is too long (max 4000 characters).' };
  const historyRaw = Array.isArray(record.history) ? record.history : [];
  const history = historyRaw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .filter((item) => (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string')
    .slice(-20)
    .map((item) => ({ role: item.role as 'user' | 'assistant', text: String(item.text).slice(0, 4000) }));
  const contextRaw = (typeof record.context === 'object' && record.context !== null ? record.context : {}) as Record<string, unknown>;
  const notes = Array.isArray(contextRaw.notes)
    ? contextRaw.notes
        .filter((n): n is Record<string, unknown> => typeof n === 'object' && n !== null && typeof (n as Record<string, unknown>).text === 'string')
        .slice(-50)
        .map((n) => ({ id: String(n.id ?? ''), text: String(n.text), createdAt: Number(n.createdAt) || 0 }))
    : [];
  const memories: Record<string, string> = {};
  if (typeof contextRaw.memories === 'object' && contextRaw.memories !== null) {
    for (const [key, value] of Object.entries(contextRaw.memories as Record<string, unknown>).slice(0, 100)) {
      if (typeof value === 'string') memories[String(key).slice(0, 80)] = value.slice(0, 500);
    }
  }
  const timers = Array.isArray(contextRaw.timers)
    ? contextRaw.timers
        .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null && typeof (t as Record<string, unknown>).endsAt === 'number')
        .slice(0, 20)
        .map((t) => ({ id: String(t.id ?? ''), label: String(t.label ?? 'Timer'), endsAt: Number(t.endsAt) }))
    : [];
  const contacts = Array.isArray(contextRaw.contacts)
    ? contextRaw.contacts
        .filter(
          (c): c is Record<string, unknown> =>
            typeof c === 'object' && c !== null && typeof (c as Record<string, unknown>).name === 'string' && typeof (c as Record<string, unknown>).number === 'string',
        )
        .slice(0, 200)
        .map((c) => ({ id: String(c.id ?? ''), name: String(c.name).slice(0, 80), number: String(c.number).slice(0, 24) }))
    : [];
  const timezone = typeof contextRaw.timezone === 'string' && contextRaw.timezone ? contextRaw.timezone : 'UTC';
  return { ok: true, body: { message, history, context: { timezone, notes, memories, timers, contacts } } };
}

export async function handleChat(
  payload: unknown,
  config: LlmConfig | null,
): Promise<{ status: number; body: ChatResponseBody | { error: string } }> {
  const parsed = validateChatBody(payload);
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };
  const { body } = parsed;
  const engineResult = respond(body.message, {
    now: new Date(),
    timezone: body.context.timezone,
    notes: body.context.notes,
    memories: body.context.memories,
    timers: body.context.timers,
    contacts: body.context.contacts,
  });
  const engineHandled = engineResult.reply !== FALLBACK_REPLY || engineResult.action.type !== 'none';
  if (engineHandled) {
    return { status: 200, body: { reply: engineResult.reply, source: 'engine', action: engineResult.action } };
  }
  if (config) {
    try {
      const reply = await callLlm(body, config);
      return { status: 200, body: { reply, source: 'llm', action: { type: 'none' } } };
    } catch {
      /* fall through to offline reply */
    }
  }
  return { status: 200, body: { reply: engineResult.reply, source: 'engine', action: engineResult.action } };
}
