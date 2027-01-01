// The offline parser: a phrase in, actions out. No network, no key, about a millisecond.
//
// It is the safety net when the language model is busy, over quota or not configured, it keeps the app working without a
// connection, and it runs in the browser on every keystroke to highlight what has been understood so far.
import type { Action, Draft, Priority } from '../../types.ts';
import { cleanTags } from '../../tasks/tags.ts';
import { findTargets } from '../match.ts';
import { capitalize, readCommand, type ParseContext } from './commands.ts';
import { closing, foldKeepingLength, opening, Phrase, words, type Span } from './phrase.ts';
import { contentWords, EN_VERB, splitPhrase } from './split.ts';
import { correct, isBlank, notesOf, readFacts, resolveWhen, type Facts } from './when.ts';

export type { ParseContext } from './commands.ts';
export type { Span } from './phrase.ts';

export interface Parsed {
  actions: Action[];
  /** Where in the text dates, times, priorities, tags and command words were found. */
  spans: Span[];
}

const any = (...parts: string[]) => parts.join('|');

// ── tags and priority ────────────────────────────────────────────────────────

const TAG = [
  words('#([\\p{L}\\p{N}_-]{1,24})'),
  words('(?:с )?(?:тегом|тэгом|меткой) ([\\p{L}\\p{N}_-]{1,24})|(?:тег|тэг|метка):?\\s+([\\p{L}\\p{N}_-]{1,24})'),
  words('with (?:the |a )?tag ([\\p{L}\\p{N}_-]{1,24})|tagged (?:as |with )?([\\p{L}\\p{N}_-]{1,24})|tag:\\s*([\\p{L}\\p{N}_-]{1,24})'),
];

const TASK_NOUN = '(?:задач[ауе]|дело|напоминание|task|reminder)';
const VERY = '(?:очень |крайне |very |really |super )?';
/** Adverbs and set phrases count anywhere. Adjectives only at the edges: "send important documents" is just a title. */
const PRIORITY: [RegExp, Priority][] = [
  [
    words(any('не ?(?:очень )?срочно', 'не ?(?:очень )?важно', 'не к спеху', 'не горит', 'без спешки', 'когда-?нибудь', 'как-нибудь', '(?:когда|если) будет время', 'по возможности', '(?:с )?низк\\p{L}+ приоритет\\p{L}*',
      '(?:with )?low priority', 'no rush', 'no hurry', 'not (?:very |that )?urgent', 'not (?:very |that )?important', 'whenever(?: possible| (?:i|you) can)?', 'some ?day', '(?:when|if) i have (?:the )?time', 'at some point', 'eventually')),
    'low',
  ],
  [
    words(any(`${VERY}(?:срочно|важно|критично)`, 'немедленно', 'как можно (?:скорее|быстрее)', 'в первую очередь', `${VERY}(?:срочн|важн)\\p{L}{2} ${TASK_NOUN}`, '(?:с )?высок\\p{L}+ приоритет\\p{L}*', 'приоритет\\p{L}*:? высок\\p{L}+',
      'asap', 'as soon as possible', 'urgently', 'right away', '(?:with )?(?:high|top) priority', `${VERY}(?:urgent|important) ${TASK_NOUN}`)),
    'high',
  ],
];
const EDGE = `(?:(?:it'?s|it is|this is|это) )?${VERY}(?:urgent|important|critical)`;
const PRIORITY_EDGE = [
  // "Urgent: call mom", "it's urgent to call mom", "urgent call mom"
  new RegExp(`^\\s*${EDGE}(?=\\s*[,:;!-]|\\s+(?:to|that|${[...EN_VERB].join('|')})\\s)`.replace(/ /g, '\\s+'), 'gu'),
  closing(`(?:(?:and|и) )?${EDGE}`),
];

function readPriority(p: Phrase): Priority {
  for (const [re, priority] of PRIORITY) if (p.read(re, 'priority', () => true)) return priority;
  return PRIORITY_EDGE.some((re) => p.read(re, 'priority', () => true)) ? 'high' : 'normal';
}

// ── title ────────────────────────────────────────────────────────────────────

/** Everything people say before getting to the point. */
const LEAD = opening(
  any(
    'ну', 'так', 'итак', 'короче', 'в общем', 'вообще', 'значит', 'слушай', 'смотри', 'э+м*', 'м+', 'а+м*', 'окей', 'ок', 'типа', 'это', 'кстати', 'пожалуйста', 'давай(?:те)?', 'привет',
    'um+', 'uh+', 'er+', 'hm+', 'ok(?:ay)?', 'so', 'well', 'like', 'hey', 'hi', 'hello', 'please', 'just', 'oh', 'alright', 'actually', 'basically',
    'и', 'но', 'еще', 'также', 'потом', 'затем', 'плюс', 'and', 'but', 'also', 'then', 'plus',
    'напомни(?:те|ть)?(?: мне| нам)?', 'напоминани[ея]', '(?:добавь|запиши|занеси|внеси)(?:те)?(?: мне| себе)?',
    '(?:добав|запи[шс]|занес|внес|созда|постав|сдела)\\p{L}+(?: мне| себе)? (?:(?:новую|еще одну|одну) )?(?:задачу|заметку|напоминание|дело|пункт)', '(?:добав|запи[шс]|занес|внес)\\p{L}+ в (?:список(?: дел| задач)?|задачи|календарь)',
    '(?:новая|новую|новое) (?:задача|задачу|дело|напоминание)', 'задач[ау]', 'таск', 'дело:',
    '(?:мне |нам )?(?:обязательно )?(?:нужно|надо|необходимо|следует|придется|пора|стоит)(?: бы| будет)?(?: не забыть)?', 'мне', '(?:я )?(?:должен|должна|хочу|хотел бы|хотела бы|хотелось бы|планирую|собираюсь)', 'не забы(?:ть|дь(?:те)?)(?: про| о)?', 'чтобы(?: я| мы)?', 'о том,? что', 'что',
    'remind me(?: to| about| that)?', 'remind(?: me)?', 'remember(?: to)?', "(?:don'?t|do not|never) forget(?: to| about)?", "(?:i|we)(?:'ve)? (?:(?:really|also|still) )?(?:need|have|want|must|should|ought|got|would like|gotta)(?: to)?", "i'?d like to", "i'?m (?:going|supposed) to", 'gotta', '(?:need|have|got) to', "let'?s", '(?:can|could|would|will) you',
    '(?:add|create|make|set|set up)(?: me)?(?: an?| another)?(?: new)? (?:task|reminder|to-?do|item)(?: to| for| called| named| that)?', 'new (?:task|reminder|to-?do)', 'to-?do', 'task', 'reminder', 'note(?: to self)?',
    'to', 'that', "it'?s", 'it is', 'this is',
  ),
);
const ADD = opening('add');
const TO_LIST = closing('в (?:мой )?(?:список(?: дел| задач)?|задачи|календарь)|(?:to|on|in|into) (?:my|the) (?:(?:to-?do|task) )?(?:list|tasks|calendar|to-?dos?)');
const TRAIL = closing('пожалуйста|please|спасибо|thanks|thank you|ладно|okay');
const DANGLING = closing("в|во|на|к|ко|до|по|с|со|и|а|но|около|от|at|on|by|in|for|to|the|an?|around|before|after|until|till|and|or|but|from|due|is|it's|это|starting|начиная");

function readTitle(p: Phrase): string {
  const wanted = p.has(words('чтобы (?:я|мы)'));
  // "Turn the heating on" keeps its "on"; "call mom on [Friday]" lost what the word belonged to.
  const cut = /\s{2,}$/.test(p.text);
  const said = new Phrase(p.rest);
  let listed = false;
  for (;;) {
    if (said.read(LEAD, null, () => true) || said.read(TRAIL, null, () => true)) continue;
    if (said.read(TO_LIST, null, () => true)) {
      listed = true;
      continue;
    }
    // "Add buy milk" and "add milk to my list", but not "add Kate to the chat".
    if (said.read(ADD, null, (m) => (listed || EN_VERB.has(said.text.slice(m[0].length).split(/\s/)[0]!) ? true : null))) continue;
    if (cut && said.read(DANGLING, null, () => true)) continue;
    break;
  }
  let title = said.rest.replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').replace(/^[\s,.;:!?"'-]+|[\s,.;:"-]+$/g, '').replace(/(?<=\p{L})[!?]+$/u, '');
  // "…чтобы я забрал документы" → "Забрать документы"
  if (wanted) title = title.replace(/^(\p{L}+[аеиуыя])л[аи]?(?=\s|$)/u, '$1ть');
  return capitalize(title);
}

const TITLE_MAX = 140;

function toDraft(title: string, notes: string, rest: Omit<Draft, 'title' | 'notes'>): Draft {
  if (title.length <= TITLE_MAX) return { title, notes, ...rest };
  // Long dictation: a short title in the list, the full text in the notes.
  return { title: `${title.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`, notes: [title, notes].filter(Boolean).join('\n'), ...rest };
}

// ── small talk ───────────────────────────────────────────────────────────────

const SMALL_TALK = new RegExp(
  `^(?:(?:${any(
    'привет(?:ик)?', 'здравствуй(?:те)?', 'добр(?:ый|ое|ой) (?:день|утро|вечер|ночи)', 'спасибо(?: большое)?', 'благодарю', 'пока', 'до свидания', 'как (?:дела|ты|жизнь|сам)', 'кто ты', 'что ты умеешь', 'помощь', 'отмена', 'стоп', 'хватит', 'да', 'нет', 'ага', 'угу', 'окей', 'ок', 'хорошо', 'понятно', 'класс', 'супер', 'молодец', 'тест', 'проверка(?: связи)?', 'алло', 'ладно', 'раз два три',
    'hi', 'hello', 'hey', 'there', 'good (?:morning|afternoon|evening|night)', 'thanks?(?: you)?(?: so much| very much| a lot)?', 'thx', 'bye', 'goodbye', 'see you', 'how are you(?: doing)?', 'who are you', 'what can you do', 'help', 'stop', 'cancel', 'never ?mind', 'yes', 'no', 'yep', 'nope', 'ok(?:ay)?', 'sure', 'great', 'cool', 'nice', 'test(?:ing)?', 'one two three', 'perfect', 'awesome',
  )})[\\s,.!?]*)+$`.replace(/(?<!\[\\s,\.!) /g, '\\s+'),
  'u',
);

// ── new tasks ────────────────────────────────────────────────────────────────

/** "Tomorrow, no wait, on Friday": the correction wins, whatever it does not mention stays. */
const SECOND_THOUGHT = words('(?:(?:ой|а|хотя|или|oh|or|well) )*(?:нет|точнее|вернее|то есть|no|wait|actually|sorry|i mean|make that|rather|scratch that)(?:[, ]+(?:нет|no|wait|sorry|i mean|actually|make that|лучше|rather))*');

function readWhenWithCorrections(p: Phrase, ctx: ParseContext): Facts {
  for (const m of p.text.matchAll(SECOND_THOUGHT)) {
    const from = m.index + m[0].length;
    const left = p.slice(0, m.index);
    const right = p.slice(from, p.text.length);
    const first = readFacts(left, ctx);
    const second = readFacts(right, ctx);
    const opensWithDate = right.spans.some((s) => p.text.slice(from, s.start - p.offset).replace(/[\s,.-]/g, '') === '');
    if (isBlank(first) || isBlank(second) || !opensWithDate) continue;
    for (const s of left.spans) p.forget(s.start - p.offset, s.end - p.offset, null);
    p.forget(m.index, from, null);
    for (const s of right.spans) p.forget(s.start - p.offset, s.end - p.offset, s.kind);
    return correct(first, second);
  }
  return readFacts(p, ctx);
}

export function parsePhrase(text: string, ctx: ParseContext): Parsed {
  const raw = text.normalize('NFC');
  const folded = foldKeepingLength(raw);
  const actions: Action[] = [];
  const spans: Span[] = [];
  if (SMALL_TALK.test(folded.trim())) return { actions, spans };

  let shared: string | null = null; // a day named up front, for the tasks joined to the first one
  let last: { action: Action & { type: 'add' }; facts: Facts } | null = null;
  let early: { facts: Facts; priority: Priority } | null = null; // "When you have time, …": said before the task itself

  for (const piece of splitPhrase(folded, raw)) {
    const p = new Phrase(raw.slice(piece.start, piece.end), piece.start);
    const previous = actions.at(-1);

    // "Delete buy milk and call mom": the second half is another target, not a new task.
    if (piece.joined && (previous?.type === 'complete' || previous?.type === 'delete')) {
      const hits = findTargets(ctx.tasks.filter((t) => !t.done), p.rest);
      if (hits.length && !readCommand(p.slice(0, p.text.length), ctx)) {
        actions.push({ type: previous.type, ids: hits.map((t) => t.id), query: p.rest.trim() });
        continue;
      }
    }

    const commands = readCommand(p, ctx);
    if (commands) {
      actions.push(...commands);
      spans.push(...p.spans);
      last = null;
      shared = null;
      continue;
    }

    const tags: string[] = [];
    for (const re of TAG) for (let tag; (tag = p.read(re, 'tag', (m) => m.slice(1).find(Boolean) ?? null)); ) tags.push(tag);
    let priority = readPriority(p);
    let facts = readWhenWithCorrections(p, ctx);
    const title = readTitle(p);
    spans.push(...p.spans);

    if (!/[\p{L}\p{N}]/u.test(title)) {
      // "Call mom. Tomorrow at five.": the second sentence completes the first.
      if (last && !isBlank(facts)) {
        last.facts = correct(last.facts, facts);
        Object.assign(last.action, resolveWhen(last.facts, ctx));
      }
      if (last && priority !== 'normal') last.action.priority = priority;
      if (!last && (priority !== 'normal' || !isBlank(facts))) early = { facts, priority };
      continue;
    }
    if (early) {
      facts = correct(early.facts, facts);
      if (priority === 'normal') priority = early.priority;
      early = null;
    }

    if (!piece.joined) shared = null;
    if (facts.date && !facts.rule) {
      const at = p.spans.find((s) => s.kind === 'date' || s.kind === 'time');
      if (at && contentWords(folded.slice(piece.start, at.start)) === 0) shared = facts.date;
    } else if (piece.joined && shared && !facts.rule && !facts.moment) {
      facts.date = shared;
      facts.today = shared === ctx.today;
    }

    const when = resolveWhen(facts, ctx);
    const action: Action & { type: 'add' } = {
      type: 'add',
      ...toDraft(title, notesOf(facts, when), { ...when, priority, tags: cleanTags(tags) }),
    };
    actions.push(action);
    last = { action, facts };
  }

  return { actions, spans: spans.sort((a, b) => a.start - b.start) };
}
