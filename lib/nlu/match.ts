// Finds the task a person means: "the bank call", "звонок маме", "молоко", "последнюю".
// A light stemmer is enough for that and works for Russian and English without a dictionary.
import type { Task } from '../types.ts';
import { compareDue } from '../dates.ts';

const STOP = new Set(
  ('про для что это эту мою моя мой мои задачу задача задачи задаче таск дело напоминание пункт из списка ' +
    'the an my our task tasks todo item reminder to of for about and with in on at from').split(' '),
);
const IRREGULAR: Record<string, string> = {
  bought: 'buy', sent: 'send', paid: 'pay', wrote: 'write', made: 'make', took: 'take', got: 'get', went: 'go',
  met: 'meet', gave: 'give', brought: 'bring', did: 'do', ran: 'run', found: 'find', fed: 'feed', sold: 'sell',
  told: 'tell', spoke: 'speak', drove: 'drive', built: 'build', taught: 'teach', left: 'leave', chose: 'choose',
};
/** Irregular past forms as a regular expression, for recognising "I sent the invoice". */
export const PAST_FORMS = Object.keys(IRREGULAR).join('|');

const RU_ENDING =
  /(?:иями|ями|ами|иях|ях|ах|ого|его|ому|ему|ыми|ими|ться|тся|ить|ать|еть|ять|уть|ыть|оть|ила|ала|ела|яла|ула|или|али|ели|ил|ал|ел|ял|ул|ая|яя|ую|юю|ое|ее|ой|ей|ые|ие|ый|ий|ых|их|ия|ии|ию|ок|ом|ем|ам|ям|ов|ев|а|я|о|е|у|ю|ы|и|ь|й)$/;
const RU_PREFIX = /^(?:пере|при|про|раз|рас|под|за|вы|от|по|на|до|из|ис|об|с|у|о)(?=\p{L}{4})/u;

export const fold = (s: string): string => s.toLowerCase().replace(/ё/g, 'е');

/** "позвонить", "звонок" → "звон"; "flights" → "flight"; "sent" → "send" */
function stem(word: string): string {
  if (/[а-я]/.test(word)) {
    let w = word.replace(/(?:ся|сь)$/, '');
    const cut = w.replace(RU_ENDING, '');
    if (cut.length >= 3) w = cut;
    return w.replace(RU_PREFIX, '');
  }
  const w = IRREGULAR[word] ?? word;
  if (w.length < 4) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  const cut = w.replace(/(?:ing|ed|es|s|e)$/, '');
  return cut.length >= 3 ? cut.replace(/([^aeiouls])\1$/, '$1') : w;
}

export function keywords(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w) && (w.length > 1 || /\d/.test(w)))
    .map(stem);
}

/** Stems match when one starts with the other, or when two long words share a long beginning. */
function similar(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (long.startsWith(short)) return short.length >= 4 || (short.length === 3 && long.length <= 5);
  return short.length >= 6 && long.startsWith(short.slice(0, 5));
}

type Candidate = Pick<Task, 'id' | 'title' | 'dueDate' | 'dueTime'> & Partial<Pick<Task, 'createdAt' | 'tags'>>;

/** Share of the spoken words found in the task, with a slight preference for titles they cover well. */
function score(query: string[], task: Candidate): number {
  const words = keywords(task.title);
  const tags = (task.tags ?? []).map((t) => stem(fold(t)));
  const hits = query.filter((q) => words.some((w) => similar(q, w)) || tags.some((t) => similar(q, t))).length;
  return hits ? hits / query.length + hits / (words.length + 1) / 100 : 0;
}

const ENOUGH = 0.6;

/** Every task the words plausibly describe, best first. */
export function matchTasks<T extends Candidate>(tasks: readonly T[], text: string): T[] {
  const query = keywords(text);
  if (!query.length) return [];
  return tasks
    .map((task) => ({ task, score: score(query, task) }))
    .filter((x) => x.score >= ENOUGH)
    .sort((a, b) => b.score - a.score || compareDue(a.task, b.task) || (b.task.createdAt ?? 0) - (a.task.createdAt ?? 0))
    .map((x) => x.task);
}

const NEWEST = /^(?:последн\p{L}+|last|latest|newest)(?: one)?$/u;
const ORDINALS = [/^(?:перв\p{L}+|first)(?: one)?$/u, /^(?:втор\p{L}+|second)(?: one)?$/u, /^(?:трет\p{L}+|third)(?: one)?$/u];

/** The single best match, or null. Also understands "the last one" and "первую". */
function findTask<T extends Candidate>(tasks: readonly T[], text: string): T | null {
  const plain = keywordsOnly(text);
  if (NEWEST.test(plain)) return [...tasks].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null;
  const nth = ORDINALS.findIndex((re) => re.test(plain));
  if (nth >= 0) return [...tasks].sort(compareDue)[nth] ?? null;
  return matchTasks(tasks, text)[0] ?? null;
}

const keywordsOnly = (text: string): string =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w))
    .join(' ');

/** "молоко и хлеб" may be one task or two. One task that covers everything wins; otherwise every part has to match. */
export function findTargets<T extends Candidate>(tasks: readonly T[], text: string): T[] {
  const whole = findTask(tasks, text);
  const parts = text.split(/\s*,\s*|\s+(?:и|and)\s+/iu).filter((p) => keywords(p).length);
  if (parts.length > 1 && !(whole && keywords(text).every((q) => keywords(whole.title).some((w) => similar(q, w))))) {
    const hits = parts.map((p) => findTask(tasks, p));
    if (hits.every((t) => t !== null) && new Set(hits).size === hits.length) return hits;
  }
  return whole ? [whole] : [];
}
