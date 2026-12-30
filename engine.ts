import { evaluateExpression, formatNumber } from './math';
import { formatPhone, isPhoneLike, isValidPhone, normalizePhone, resolveTarget } from './contacts';
import type { EngineContext, EngineResult } from './types';

export const FALLBACK_REPLY =
  'I am not certain how to handle that request with my local command engine, sir. You can ask for time, arithmetic, timers, notes, memories, weather, calls, messages or contacts — or connect an LLM to unlock open-ended conversation.';

const JOKES = [
  'Why did the developer go broke? Because he used up all his cache.',
  'I would tell you a UDP joke, but you might not get it.',
  'There are only two hard things in computing: cache invalidation, naming things, and off-by-one errors.',
];

const KNOWN_CITIES = [
  'London', 'Paris', 'New York', 'Tokyo', 'Delhi', 'New Delhi', 'Mumbai', 'Bengaluru', 'Bangalore', 'Hyderabad',
  'Chennai', 'Kolkata', 'Pune', 'Dubai', 'Singapore', 'Sydney', 'Berlin', 'Madrid', 'Rome', 'Toronto',
  'Los Angeles', 'San Francisco', 'Seattle', 'Chicago', 'Moscow', 'Beijing', 'Shanghai', 'Hong Kong',
  'Auckland', 'Cairo', 'Istanbul', 'Bangkok', 'Jakarta', 'Manila', 'Seoul', 'Karachi', 'Dhaka', 'Kathmandu',
  'Itanagar', 'Guwahati', 'Imphal', 'Shillong', 'Aizawl', 'Kohima', 'Agartala', 'Gangtok', 'Srinagar', 'Jammu', 'Leh',
];

function normalize(input: string): string {
  return input.trim().replace(/\s+/g, ' ').replace(/[.?!]+$/g, '');
}

function lower(input: string): string {
  return normalize(input).toLowerCase();
}

function titleCase(input: string): string {
  return input.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatClock(now: Date, timezone: string): { time: string; date: string; weekday: string } {
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const dateFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const weekdayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'long' });
  return { time: timeFmt.format(now), date: dateFmt.format(now), weekday: weekdayFmt.format(now) };
}

interface Duration {
  seconds: number;
  label: string;
}

export function parseDuration(text: string): Duration | null {
  const numberWords: Record<string, number> = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    fifteen: 15, twenty: 20, thirty: 30, forty: 40, forty5: 45, fifty: 50, sixty: 60, 'half a': 0.5,
  };
  const unitSeconds: Record<string, number> = {
    s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
    m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
    h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
    d: 86400, day: 86400, days: 86400,
  };

  const lowered = text.toLowerCase();
  const total = { seconds: 0 };
  const parts = [...lowered.matchAll(/(\d+(?:\.\d+)?|half a|a|an|[a-z]+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\b/g)];
  if (parts.length === 0) return null;

  for (const match of parts) {
    const rawNum = match[1];
    const rawUnit = match[2];
    const num = /^\d/.test(rawNum) ? Number(rawNum) : numberWords[rawNum];
    const unit = unitSeconds[rawUnit];
    if (num === undefined || num === null || Number.isNaN(num) || !unit) continue;
    total.seconds += num * unit;
  }
  if (total.seconds <= 0) return null;
  const seconds = Math.min(24 * 3600, Math.round(total.seconds));
  return { seconds, label: humanizeDuration(seconds) };
}

export function humanizeDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const minutes = Math.floor(s / 60);
  const remSec = s % 60;
  if (minutes < 60) return remSec ? `${minutes}m ${remSec}s` : `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const remMin = minutes % 60;
  return remMin ? `${hours}h ${remMin}m` : `${hours} hour${hours === 1 ? '' : 's'}`;
}

function tryMath(message: string): string | null {
  const stripped = normalize(message)
    .replace(/^(?:what(?:'s| is)|calculate|compute|solve|tell me|how much is|what does)\s+/i, '')
    .replace(/\bequal to\??$/i, '')
    .trim();
  if (!/[0-9]/.test(stripped) || !/[+\-*/%^x×÷]|\b(?:plus|minus|times|divided by|multiplied by|over|power of)\b/i.test(stripped)) {
    return null;
  }
  if (/[a-z]{3,}/i.test(stripped.replace(/\b(plus|minus|times|divided|by|multiplied|over|power|of)\b/gi, ''))) {
    return null;
  }
  const result = evaluateExpression(stripped);
  if (!result.ok) return null;
  return `That comes to ${formatNumber(result.value)}${Number.isInteger(result.value) ? '' : ''}, sir.`;
}

function tryTimer(message: string, lowerMsg: string): EngineResult | null {
  if (/^(?:cancel|stop|clear|delete|remove)\s+(?:all\s+)?(?:the\s+)?timers?\b/.test(lowerMsg)) {
    return { reply: 'All timers have been cancelled, sir.', action: { type: 'cancel_timers' } };
  }
  const timerMatch = lowerMsg.match(/^(?:set|start|create)?\s*(?:a|an|the)?\s*timer\s*(?:for|of)?\s*(.+)$/);
  const remindMatch = lowerMsg.match(/^remind me\s+(?:in|after)\s+(.+)$/);
  if (!timerMatch && !remindMatch) return null;
  const durationText = (timerMatch ? timerMatch[1] : remindMatch ? remindMatch[1] : '').replace(/\bfrom now\b/g, '').trim();
  const duration = parseDuration(durationText);
  if (!duration) {
    return {
      reply: 'I could not make out that duration, sir. Try something like "set a timer for five minutes".',
      action: { type: 'none' },
    };
  }
  return {
    reply: `Timer set for ${duration.label}, sir. I shall alert you the moment it elapses.`,
    action: { type: 'start_timer', label: duration.label, seconds: duration.seconds },
  };
}

function tryNotes(message: string, lowerMsg: string, ctx: EngineContext): EngineResult | null {
  if (/^(?:list|show|read|what are)\s+(?:my\s+|the\s+)?notes\b/.test(lowerMsg) || lowerMsg === 'notes') {
    if (ctx.notes.length === 0) return { reply: 'Your notebook is empty, sir.', action: { type: 'none' } };
    const list = ctx.notes.map((n, i) => `${i + 1}. ${n.text}`).join('\n');
    return { reply: `You have ${ctx.notes.length} note${ctx.notes.length === 1 ? '' : 's'}, sir:\n${list}`, action: { type: 'none' } };
  }
  if (/^(?:clear|delete|erase)\s+(?:all\s+)?(?:my\s+)?notes\b/.test(lowerMsg)) {
    return { reply: 'Your notebook has been cleared, sir.', action: { type: 'clear_notes' } };
  }
  const deleteMatch = lowerMsg.match(/^(?:delete|remove|erase)\s+note\s+(?:number\s+)?(\d+)$/);
  if (deleteMatch) {
    const index = Number(deleteMatch[1]) - 1;
    if (index < 0 || index >= ctx.notes.length) {
      return { reply: 'There is no note by that number, sir.', action: { type: 'none' } };
    }
    return { reply: `Note ${index + 1} has been removed, sir.`, action: { type: 'delete_note', index } };
  }
  const addMatch = normalize(message).match(/^(?:take|make|add|write|jot down|save)\s+(?:a\s+)?note(?:\s*[:,-]?\s*|\s+that\s+)(.+)$/i);
  if (addMatch) {
    const noteText = addMatch[1].trim();
    if (!noteText) return { reply: 'What shall I write down, sir?', action: { type: 'none' } };
    return { reply: `Noted, sir: "${noteText}".`, action: { type: 'add_note', text: noteText } };
  }
  const noteColon = normalize(message).match(/^note\s*[:,-]\s*(.+)$/i);
  if (noteColon) {
    const noteText = noteColon[1].trim();
    return { reply: `Noted, sir: "${noteText}".`, action: { type: 'add_note', text: noteText } };
  }
  return null;
}

function tryMemory(message: string, lowerMsg: string, ctx: EngineContext): EngineResult | null {
  if (/^(?:clear|forget)\s+(?:all\s+)?(?:my\s+)?(?:memories|memory|facts)\b/.test(lowerMsg)) {
    return { reply: 'All stored memories have been wiped, sir.', action: { type: 'forget_all' } };
  }
  if (/^(?:what do you remember|show|list|read)\s*(?:my\s+)?memor(?:y|ies)\b/.test(lowerMsg) || lowerMsg === 'memories') {
    const keys = Object.keys(ctx.memories);
    if (keys.length === 0) return { reply: 'I have nothing stored about you yet, sir.', action: { type: 'none' } };
    const list = keys.map((k) => `- ${titleCase(k)}: ${ctx.memories[k]}`).join('\n');
    return { reply: `Here is what I remember, sir:\n${list}`, action: { type: 'none' } };
  }
  const forgetMatch = lowerMsg.match(/^(?:forget|delete|remove)\s+(?:that\s+)?(?:(?:my|the)\s+)?([a-z0-9 _-]{2,40})$/);
  if (forgetMatch && !/^note/.test(forgetMatch[1])) {
    const key = forgetMatch[1].trim();
    if (ctx.memories[key] !== undefined) {
      return { reply: `I have forgotten your ${key}, sir.`, action: { type: 'forget', key } };
    }
    return { reply: `I had nothing stored for "${key}", sir.`, action: { type: 'none' } };
  }
  const rememberMatch = normalize(message).match(/^(?:remember|save|store|keep in mind)\s+(?:that\s+)?(?:my\s+)?(.{2,80})$/i);
  if (rememberMatch) {
    const clause = rememberMatch[1].trim();
    const isMatch = clause.match(/^(.{1,40}?)\s+(?:is|are|equals)\s+(.{1,80})$/i);
    if (isMatch) {
      const key = isMatch[1].trim().toLowerCase();
      const value = isMatch[2].trim();
      return { reply: `Understood, sir. I shall remember that ${key} is ${value}.`, action: { type: 'remember', key, value } };
    }
    const key = 'note';
    const existing = ctx.memories[key];
    const value = existing ? `${existing}; ${clause}` : clause;
    return { reply: `I shall keep that in mind, sir: ${clause}.`, action: { type: 'remember', key, value } };
  }
  const recallMatch = lowerMsg.match(/^(?:what(?:'s| is)|do you remember|who is|what are|tell me)\s+(?:my\s+|the\s+)?([a-z0-9 _-]{2,40})\??$/);
  if (recallMatch) {
    const key = recallMatch[1].trim();
    if (ctx.memories[key] !== undefined) {
      return { reply: `Your ${key} is ${ctx.memories[key]}, sir.`, action: { type: 'none' } };
    }
  }
  return null;
}

function tryContact(message: string, lowerMsg: string): EngineResult | null {
  // "save Daniel as 9876543210", "save 9876543210 as Daniel", "add contact Daniel 9876543210"
  const patterns: RegExp[] = [
    /^(?:add|save|new)\s+(?:a\s+)?contact\s*,?\s+(.+?)\s*[,:-]\s*(\+?[\d][\d\s().-]{3,})$/i,
    /^(?:save|add|store)\s+(.+?)\s+as\s+(\+?[\d][\d\s().-]{3,})$/i,
    /^(?:save|add|store)\s+(\+?[\d][\d\s().-]{3,})\s+as\s+(.+)$/i,
  ];
  for (const pattern of patterns) {
    const match = normalize(message).match(pattern);
    if (!match) continue;
    const first = match[1].trim();
    const second = match[2].trim();
    const firstIsPhone = isPhoneLike(first);
    const name = firstIsPhone ? second : first;
    const numberRaw = firstIsPhone ? first : second;
    if (!isValidPhone(numberRaw)) {
      return { reply: 'That phone number does not look right, sir.', action: { type: 'none' } };
    }
    const number = normalizePhone(numberRaw);
    return {
      reply: `Noted, sir. I shall save ${titleCase(name)} as ${formatPhone(number)}.`,
      action: { type: 'add_contact', name: titleCase(name), number },
    };
  }
  return null;
}

function tryCall(message: string, lowerMsg: string, ctx: EngineContext): EngineResult | null {
  const match = lowerMsg.match(/^(?:call|dial|phone|ring)\s+(?:up\s+)?(.+)$/);
  if (!match) return null;
  const target = match[1].replace(/\s+please$/, '').trim();
  if (!target) return { reply: 'Whom shall I call, sir?', action: { type: 'none' } };
  if (/^(?:a |the )?(?:taxi|cab|ambulance|police|fire|help|you|me)$/.test(target)) return null;

  const contacts = ctx.contacts ?? [];
  const resolved = resolveTarget(target, contacts);
  if (resolved.number) {
    const label = resolved.name || formatPhone(resolved.number);
    return {
      reply: `Calling ${label} on ${formatPhone(resolved.number)} now, sir. Confirm the dialler on your screen.`,
      action: { type: 'start_call', target: label, number: resolved.number, contactName: resolved.name },
    };
  }
  if (resolved.name) {
    return {
      reply: `I do not have a number for ${titleCase(resolved.name)}, sir. Say "save ${resolved.name} as" followed by the number, or tell me the digits to dial.`,
      action: { type: 'none' },
    };
  }
  return { reply: 'Whom shall I call, sir?', action: { type: 'none' } };
}

function tryMessage(message: string, lowerMsg: string, ctx: EngineContext): EngineResult | null {
  const patterns: RegExp[] = [
    /^(?:send\s+)?(?:a\s+)?(sms|text|message|whatsapp)\s+(?:message\s+)?to\s+(.+?)\s+(?:saying|that says|with|:)\s+(.+)$/i,
    /^(?:send\s+)?(?:a\s+)?(sms|text|message|whatsapp)\s+to\s+(.+?)\s+saying\s+(.+)$/i,
  ];
  for (const pattern of patterns) {
    const match = normalize(message).match(pattern);
    if (!match) continue;
    const channelWord = match[1].toLowerCase();
    const channel = channelWord === 'whatsapp' ? 'whatsapp' : 'sms';
    const targetRaw = match[2].trim();
    const text = match[3].trim();
    const contacts = ctx.contacts ?? [];
    const resolved = resolveTarget(targetRaw, contacts);
    if (!resolved.number) {
      if (resolved.name) {
        const known = contacts.find((c) => c.name.toLowerCase().includes(resolved.name.toLowerCase()));
        if (known) {
          return {
            reply: `Drafting a ${channel === 'whatsapp' ? 'WhatsApp' : 'text'} message to ${known.name}, sir. Confirm the send on your screen.`,
            action: { type: 'compose_message', channel, target: known.name, number: known.number, text },
          };
        }
      }
      return { reply: `I do not have a number for ${titleCase(resolved.name || targetRaw)}, sir. Save the contact first.`, action: { type: 'none' } };
    }
    const label = resolved.name || formatPhone(resolved.number);
    return {
      reply: `Drafting a ${channel === 'whatsapp' ? 'WhatsApp' : 'text'} message to ${label}, sir: "${text}". Confirm the send on your screen.`,
      action: { type: 'compose_message', channel, target: label, number: resolved.number, text },
    };
  }
  if (/^(?:send\s+)?(?:an?\s+)?(?:sms|text|message|whatsapp)\s+to\s+/i.test(lowerMsg)) {
    return { reply: 'Try: "send a text to Daniel saying I am running late".', action: { type: 'none' } };
  }
  return null;
}

function tryWeather(message: string, lowerMsg: string): EngineResult | null {
  if (!/\b(?:weather|temperature|forecast|raining|rain)\b/.test(lowerMsg)) return null;
  if (/\b(?:what(?:'s| is) the weather|weather report|forecast|how(?:'s| is) the weather)\b/.test(lowerMsg)) {
    const inMatch = normalize(message).match(/(?:\bin|\bfor|\bat)\s+([A-Za-z .'-]{2,40})$/i);
    let city = inMatch ? inMatch[1].trim() : '';
    if (!city) {
      const known = KNOWN_CITIES.find((c) => lowerMsg.includes(c.toLowerCase()));
      if (known) city = known;
    }
    if (!city) return { reply: 'Which city shall I check the weather for, sir?', action: { type: 'none' } };
    return { reply: `Checking the weather for ${titleCase(city)} now, sir.`, action: { type: 'fetch_weather', city } };
  }
  return null;
}

export function respond(message: string, ctx: EngineContext): EngineResult {
  const text = normalize(message);
  const lowerMsg = text.toLowerCase();
  const none = { action: { type: 'none' } as const };

  if (!text) return { reply: 'I am listening, sir.', ...none };

  if (/^(?:hi|hello|hey|yo|good (?:morning|afternoon|evening)|jarvis)\b/i.test(lowerMsg)) {
    const { time } = formatClock(ctx.now, ctx.timezone);
    return { reply: `Good to hear you, sir. It is ${time}. How may I assist?`, ...none };
  }

  if (/\b(?:your name|who are you|what are you)\b/.test(lowerMsg)) {
    return { reply: 'I am J.A.R.V.I.S — Just A Rather Very Intelligent System — at your service, sir.', ...none };
  }

  if (/^(?:thanks|thank you|cheers)\b/.test(lowerMsg)) {
    return { reply: 'Always a pleasure, sir.', ...none };
  }

  if (/^(?:help|what can you do|commands)\b/.test(lowerMsg)) {
    return {
      reply: 'I can tell the time and date, do quick arithmetic, set timers, keep notes and memories, check the weather, dial contacts, draft texts and WhatsApp messages, flip a coin, roll a die, and hold a full conversation. Try: "call Daniel", "send a text to Daniel saying I am running late", "save Daniel as 9876543210", "set a timer for 5 minutes", or "weather in London".',
      ...none,
    };
  }

  const hasTimeIntent = /\b(?:time|clock)\b/.test(lowerMsg) && !/timer|weather/.test(lowerMsg);
  if (/what(?:'s| is) the time|what time is it|current time|time now|^time\b|^what time/.test(lowerMsg) || hasTimeIntent) {
    const { time } = formatClock(ctx.now, ctx.timezone);
    return { reply: `It is ${time}, sir.`, ...none };
  }

  if (/what(?:'s| is) (?:the )?date|what (?:day|date) is (?:it|today)|today's date|^date\b/.test(lowerMsg)) {
    const { weekday, date } = formatClock(ctx.now, ctx.timezone);
    return { reply: `Today is ${weekday}, ${date}, sir.`, ...none };
  }

  const mathReply = tryMath(message);
  if (mathReply) return { reply: mathReply, ...none };

  const timer = tryTimer(message, lowerMsg);
  if (timer) return timer;

  const notes = tryNotes(message, lowerMsg, ctx);
  if (notes) return notes;

  const contact = tryContact(message, lowerMsg);
  if (contact) return contact;

  const memory = tryMemory(message, lowerMsg, ctx);
  if (memory) return memory;

  const call = tryCall(message, lowerMsg, ctx);
  if (call) return call;

  const messageReply = tryMessage(message, lowerMsg, ctx);
  if (messageReply) return messageReply;

  const weather = tryWeather(message, lowerMsg);
  if (weather) return weather;

  if (/\b(?:tell me a joke|another joke|make me laugh|joke)\b/.test(lowerMsg)) {
    return { reply: JOKES[Math.floor(ctx.now.getTime() / 1000) % JOKES.length], ...none };
  }

  if (/\bflip a coin\b/.test(lowerMsg)) {
    const outcome = ctx.now.getTime() % 2 === 0 ? 'Heads' : 'Tails';
    return { reply: `${outcome}, sir.`, ...none };
  }

  if (/\broll (?:a |the )?(?:die|dice)\b/.test(lowerMsg)) {
    const value = (ctx.now.getTime() % 6) + 1;
    return { reply: `You rolled a ${value}, sir.`, ...none };
  }

  if (/\b(?:how many )?timers? (?:active|running|set)\b/.test(lowerMsg) || /\bany timers?\b/.test(lowerMsg)) {
    if (ctx.timers.length === 0) return { reply: 'There are no active timers, sir.', ...none };
    const list = ctx.timers
      .map((t) => {
        const remaining = Math.max(0, Math.round((t.endsAt - ctx.now.getTime()) / 1000));
        return `- ${t.label} (${humanizeDuration(remaining)} remaining)`;
      })
      .join('\n');
    return { reply: `You have ${ctx.timers.length} active timer${ctx.timers.length === 1 ? '' : 's'}, sir:\n${list}`, ...none };
  }

  if (/\b(?:bye|goodbye|good night|shut down)\b/.test(lowerMsg)) {
    return { reply: 'Standing by, sir. Call on me whenever you need.', ...none };
  }

  if (/\b(?:status report|system status|systems? check)\b/.test(lowerMsg)) {
    return { reply: 'All systems are nominal, sir. Core services, voice pipeline, and memory are online.', ...none };
  }

  return { reply: FALLBACK_REPLY, ...none };
}
