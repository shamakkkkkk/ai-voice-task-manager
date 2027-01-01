// Opens a live conversation. The browser talks to Google directly over WebRTC, so audio never passes through our
// server; all it gets from us is a token that works for this one conversation and expires by itself.
import type { Locale } from '../types.ts';
import type { Gemini } from '../ai/gemini.ts';
import { shownTasks, situation, type Situation } from '../ai/prompt.ts';
import { TOOLS } from './tools.ts';

export interface LiveSession {
  id: string;
  token: string;
  expiresAt: number;
}

const LANGUAGE: Record<Locale, { name: string; code: string }> = { ru: { name: 'Russian', code: 'ru' }, en: { name: 'English', code: 'en-US' } };
const LIFETIME_MS = 30 * 60_000;

const instructions = (locale: Locale, context: string) => `You are the voice of a to-do list app, on a call with the person whose list it is.
Speak ${LANGUAGE[locale].name}, unless they speak another language to you. Sound calm and friendly, and be brief: one or two short sentences, no lists of symbols, dates the way people say them ("tomorrow at five").
Only a function call changes the list; saying so does not. Whenever they want something added, changed, deleted or taken back, call the function first, once, and speak when it has answered. "No, undo that" or "Нет, отмени" always needs a call of undo, unless it answers a question you have just asked. Do not ask for confirmation, except before deleting several tasks at once.
When something is unclear, ask one short question. When you cannot find a task, say so. When they say goodbye or that this is all, say goodbye in a few words; the app then hangs up.
A weekday named on its own is never today: take its date from the calendar below. Hours from 1 to 6 are in the afternoon unless stated otherwise. A time without a day is today if it is still ahead, otherwise tomorrow. Morning is 09:00, afternoon 14:00, evening 19:00.
You only look after this list. If they want something else, say so kindly.

${context}`;

export async function openLiveSession(gemini: Gemini, input: Situation & { locale: Locale }, env: Record<string, string | undefined> = process.env): Promise<LiveSession> {
  const { locale, tasks } = input;
  const { id } = await gemini.post<{ id: string }>('v1beta/interactions', {
    model: env.GEMINI_LIVE_MODEL?.trim() || 'gemini-live-1',
    store: false,
    system_instruction: instructions(locale, situation(input, shownTasks(tasks, ''))),
    tools: TOOLS,
    generation_config: { thinking_level: 'minimal', speech_config: [{ voice: env.GEMINI_LIVE_VOICE?.trim() || 'Fola', language: LANGUAGE[locale].code }] },
  }, 10_000);
  const expiresAt = Date.now() + LIFETIME_MS;
  const token = await gemini.post<{ auth_token: string }>(`v1beta/interactions/${encodeURIComponent(id)}/auth_tokens`, { expire_time: new Date(expiresAt).toISOString() }, 10_000);
  return { id, token: token.auth_token, expiresAt };
}
