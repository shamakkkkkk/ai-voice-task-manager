// Turns a phrase into actions: the language model first, the offline parser whenever that does not work out.
import type { Action } from '../types.ts';
import { GeminiError, getGemini, type Failure, type Gemini } from '../ai/gemini.ts';
import { readReply, schemaFor, shownTasks, situation, SYSTEM, type Situation } from '../ai/prompt.ts';
import { isOverdue } from '../dates.ts';
import { parsePhrase } from './local/index.ts';
import { fold } from './match.ts';

export interface Heard {
  text: string; // what was said; for audio, what the model made of it
  actions: Action[];
  engine: 'gemini' | 'local';
  model: string | null;
  ms: number;
  /** Why the offline parser had to step in although a key is configured. */
  fallback: Failure | null;
}

export interface Recording {
  data: string; // base64
  type: string;
}

const PHRASE_BUDGET_MS = 7000; // after that the person is better served by the parser
const AUDIO_BUDGET_MS = 20_000;

const failure = (err: unknown): Failure => {
  if (err instanceof GeminiError) {
    console.warn(`[ai] ${err.kind}: ${err.message}`);
    return err.kind;
  }
  console.warn('[ai] unexpected answer:', err instanceof Error ? err.message.slice(0, 300) : err);
  return 'refused';
};

/**
 * "Dentist on Monday at nine" is a second appointment, but the model likes to move the one on the list, and that would be
 * lost. So the parser, which takes words literally, is asked as well: when a phrase is nothing but the name of a task and
 * a moment, and that task is still ahead, both stay.
 */
function keepBoth(actions: Action[], text: string, input: Situation): Action[] {
  const moved = (a: Action) => (a.type === 'update' && a.set.dueDate && a.ids.length === 1 ? input.tasks.find((t) => t.id === a.ids[0]) : undefined);
  if (!actions.some(moved)) return actions;
  const named = new Set(parsePhrase(text, input).actions.map((a) => (a.type === 'add' ? fold(a.title) : '')));
  return actions.map((a) => {
    const task = moved(a);
    if (a.type !== 'update' || !task?.dueDate || isOverdue(task, input) || !named.has(fold(task.title))) return a;
    return { type: 'add', title: task.title, notes: '', dueDate: null, dueTime: null, priority: 'normal', tags: [], repeat: null, ...a.set };
  });
}

export async function understand(text: string, input: Situation, gemini: Gemini | null = getGemini()): Promise<Heard> {
  const started = performance.now();
  const since = () => Math.round(performance.now() - started);
  let fallback: Failure | null = null;
  if (gemini) {
    try {
      const shown = shownTasks(input.tasks, text);
      const { answer, model } = await gemini.ask({ system: SYSTEM, input: `${situation(input, shown)}\n\nThe phrase: ${JSON.stringify(text)}`, schema: schemaFor(false), budgetMs: PHRASE_BUDGET_MS });
      return { text, actions: keepBoth(readReply(answer, shown, input).actions, text, input), engine: 'gemini', model, ms: since(), fallback };
    } catch (err) {
      fallback = failure(err);
    }
  }
  return { text, actions: parsePhrase(text, input).actions, engine: 'local', model: null, ms: since(), fallback };
}

/** For browsers without speech recognition. There is no offline way to do this, so a failure is a failure. */
export async function understandAudio({ data, type }: Recording, input: Situation, gemini: Gemini | null = getGemini()): Promise<Heard | Failure | 'off'> {
  if (!gemini) return 'off';
  const started = performance.now();
  const shown = shownTasks(input.tasks, '');
  try {
    const { answer, model } = await gemini.ask({
      system: SYSTEM,
      input: [{ type: 'audio', data, mime_type: type }, { type: 'text', text: `${situation(input, shown)}\n\nThe phrase is in the recording. If nobody speaks, return an empty transcript and no actions.` }],
      schema: schemaFor(true),
      budgetMs: AUDIO_BUDGET_MS,
    });
    const { actions, transcript } = readReply(answer, shown, input);
    return { text: transcript, actions: keepBoth(actions, transcript, input), engine: 'gemini', model, ms: Math.round(performance.now() - started), fallback: null };
  } catch (err) {
    return failure(err);
  }
}
