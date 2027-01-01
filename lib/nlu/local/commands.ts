// Recognises commands about existing tasks and questions about the list. Everything else is a new task.
//
// Some verbs are unmistakable ("отметь", "reschedule"). Others are just as likely to be the task itself ("убери комнату",
// "cancel the Netflix subscription"), so they only count as commands when they point at a task that exists.
import type { Action, Clock, Draft, Priority, Scope, Task } from '../../types.ts';
import { addDays } from '../../dates.ts';
import { tasksInScope } from '../../tasks/view.ts';
import { findTargets, keywords, PAST_FORMS } from '../match.ts';
import { closing, opening, Phrase, words } from './phrase.ts';
import { isBlank, readFacts, readShift, resolveWhen, shiftDue, type Facts } from './when.ts';

type KnownTask = Pick<Task, 'id' | 'title' | 'dueDate' | 'dueTime'> & Partial<Task>;

export interface ParseContext extends Clock {
  tasks: readonly KnownTask[];
}

const POLITE = '(?:(?:пожалуйста|please|ну|так|а|и|and|hey|ok|okay|can you|could you|давай|слушай)[, ]+)*';
const TASK_WORD = 'задач[ауеи]?|дел[оа]|напоминани[ея]|пункт|таск|tasks?|reminders?|to-?dos?|items?';
const start = (source: string) => opening(`${POLITE}(?:${source})`);

// ── priorities, shared with new tasks ────────────────────────────────────────

const HIGH = 'срочн\\p{L}{1,3}|важн\\p{L}{1,3}|критичн\\p{L}{1,3}|(?:с )?высок\\p{L}+ приоритет\\p{L}*|приоритет\\p{L}* высок\\p{L}+|(?:to )?(?:high|top) priority|priority high|urgent|important|critical|asap';
const LOW = 'не ?срочн\\p{L}{1,3}|не ?важн\\p{L}{1,3}|(?:с )?низк\\p{L}+ приоритет\\p{L}*|приоритет\\p{L}* низк\\p{L}+|(?:to )?low priority|priority low|not (?:urgent|important)|unimportant';
const NORMAL = '(?:обычн|нормальн|средн)\\p{L}+(?: приоритет\\p{L}*)?|(?:to )?(?:normal|medium) priority|priority normal';
const PRIORITY: [RegExp, Priority][] = [[words(LOW), 'low'], [words(HIGH), 'high'], [words(NORMAL), 'normal']];

// ── verbs ────────────────────────────────────────────────────────────────────

const DONE_WORD = '(?:(?:как|as) )?(?:выполнен\\p{L}*|сделан\\p{L}*|готов\\p{L}*|завершен\\p{L}*|done|complete|completed|finished)';
const COMPLETE = {
  strong: [
    start(`отметь|вычеркни|зачеркни|(?:закрой|заверши|выполни) (?:${TASK_WORD})|check off|tick off|cross off|cross out|(?:complete|finish) (?:the |my )?(?:${TASK_WORD})|(?:i'?m )?done with`),
    start(`mark(?=.*(?<!\\p{L})(?:done|complete|completed|finished)(?!\\p{L}))`),
    start('(?:я )?(?:уже )?(?:сделал|закончил|выполнил|завершил)[аи]?(?= )|i(?:\'ve| have)? (?:already |just )?(?:finished|completed|done)'),
  ],
  weak: [
    start('закрой|заверши|закончи|выполни|complete|finish|done|close'),
    // "Я позвонил маме", "I've sent the invoice": the past tense of something on the list. The verb stays in the query.
    /^\s*(?:(?:я|мы)\s+)?(?:(?:уже|наконец(?:-то)?)\s+)*(?=\p{L}{2,}(?:л|ла|ли|лся|лась|лись)(?!\p{L}))/gu,
    new RegExp(`^\\s*(?:i|we)(?:'ve|\\s+have)?\\s+(?:(?:already|just|finally)\\s+)*(?!(?:need|feed|proceed|exceed)(?!\\p{L}))(?=(?:\\p{L}{2,}ed|${PAST_FORMS})(?!\\p{L}))`, 'gu'),
  ],
};
const DELETE = {
  strong: [
    start(`удали|(?:убери|сотри|отмени|выкинь) (?:${TASK_WORD})|(?:убери|вычеркни) из (?:списка|задач|дел)`),
    start(`(?:delete|remove|cancel|drop|erase) (?:the |my |that )?(?:${TASK_WORD})`),
    start(`(?:delete|remove|cancel|drop|erase)(?= .*(?:(?<!\\p{L})(?:task|reminder|todo)|(?:from|off) (?:my |the )?(?:list|tasks))\\s*[.!]?$)`),
  ],
  // The infinitive reads like a to-do: "удалить старые фото".
  weak: [start('удалить|убери|отмени|сотри|выкинь|забудь про|delete|remove|cancel|drop|erase|discard|scratch|get rid of|forget(?: about)?')],
};
const REOPEN = { strong: [], weak: [start('верни|возобнови|восстанови|reopen|restore|uncheck|unmark')] };
const MOVE = {
  strong: [start('перенеси|сдвинь|подвинь|передвинь|перепланируй|reschedule|postpone|snooze|push back|delay')],
  weak: [start('перенести|отложи|переставь|поставь|измени|смени|move|push|shift|bump|change|set|put off|bring forward|bring'), start('put(?= .* off(?!\\p{L}))')],
};
/** "Push it back to Friday", "put the call off": these belong to the verb, "время звонка" is just the call. */
const PARTICLE = words('off|back|forward|over|время|дату|срок|дедлайн|(?:the )?(?:time|date|deadline)(?: (?:of|for))?');
/** After these verbs "на 2 часа" is a distance; after the others it is a time of day. */
const SHIFTING = /(?:сдвинь|подвинь|передвинь|отложи|postpone|snooze|delay|push|bump|shift|put off|bring)/;
const RENAME = {
  strong: [start('переименуй|rename')],
  weak: [start('переименовать|измени|исправь|замени|change|edit|replace')],
};
const MARK = start('сделай|пометь|отметь|поставь|задай|установи|смени|измени|повысь|подними|понизь|снизь|make|mark|set|flag|change|give');
const REPEAT = start('повторяй|повторять|повтори|repeat|make');
const CLEAR = start('(?:убери|сними|удали|очисти|отмени|remove|clear|delete|drop) (?:the )?(дату|срок|дедлайн|due date|date|deadline|due time|время|time|повтор\\p{L}*|repeat\\p{L}*|recurrence|приоритет|priority)(?: (?:у|с|для|из|от|from|of|on|for))?');
const CLEAR_DONE = start('(?:удали|очисти|убери|сотри|clear|delete|remove)(?: (?:все|всё|all|the|my))* (?:выполненн\\p{L}+|сделанн\\p{L}+|завершенн\\p{L}+|готов\\p{L}+|completed|done|finished)(?: (?:задач\\p{L}*|дел\\p{L}*|tasks?|items?|ones|todos?))?\\s*[.!]?$');

/** Only when nothing else is said. "Отмени всё" counts as well: nobody should lose a whole list over two words. */
const UNDO = start(
  "(?:(?:нет|ой|no|oops)[, ]+)*(?:отмени(?:ть)?|верни|undo|revert|cancel (?:it|that)|take (?:it|that) back)(?: (?:это|все|всё|последн\\p{L}+|обратно|назад|как было|действи\\p{L}+|изменени\\p{L}+|it|that|all|everything|the|last|one|change|action))*[\\s.!]*$",
);

const EVERYTHING = words('все|всё|everything|all(?: of)?(?: the| my)?(?: tasks| items)?|every task');
const CROWD_NOISE = words(`${TASK_WORD}|дела|открыт\\p{L}+|активн\\p{L}+|мои|open|active|the|my|of|for|from|на|за|с`);
const OVERDUE = words('просрочен\\p{L}*|пропущен\\p{L}*|overdue|late|missed');

// ── questions ────────────────────────────────────────────────────────────────

const LIST_NOUN = '(?:задач\\p{L}*|дел[аои]?|план\\p{L}*|напоминани\\p{L}*|встреч\\p{L}*|список|списк\\p{L}+|tasks?|todos?|to-dos?|reminders?|plans?|list|agenda|schedule|appointments?|meetings?)';
const SCOPE_WORD = '(?:сегодня|завтра|послезавтра|недел\\p{L}+|просрочен\\p{L}*|выполнен\\p{L}*|today|tomorrow|tonight|week|overdue|completed|done)';
const URGENCY = '(?:не ?)?(?:срочн|важн)\\p{L}+|(?:not )?(?:urgent|important)';
const QUESTIONS = [
  start(`что(?= (?:${URGENCY}|у меня|у нас|мне|там|нужно|надо|запланировано|осталось|просрочено|в списке|на|по плану|дальше|сегодня|завтра|я (?:не )?(?:успел|сделал)\\p{L}*|\\p{L}+(?:ть|ти|чь)(?:ся|сь)?)(?!\\p{L}))|какие|сколько(?= .*(?:задач|дел|план|встреч))|есть (?:ли|что)(?:-?(?:нибудь|то|либо))?|чем (?:я )?занят\\p{L}*`),
  // Only filler may stand between the verb and the list: "read a book tonight" is a plan, not a question.
  start(`(?:покажи|перечисли|прочитай|прочти|зачитай|назови|расскажи|show|list|read(?: out)?|tell)(?=(?: (?:мне|все|всё|мои|что|про|о|на|за|me|all|my|the|of|what(?:'s)?|is|for|about|${URGENCY}))* (?:(?:${LIST_NOUN}|${SCOPE_WORD}|everything)(?!\\p{L})|(?:${URGENCY})[\\s.!?]*$))`),
  start("what(?:'s| is| are| do i| have i| tasks| did i)?|which tasks|how many|how much(?= .*(?:tasks|to do))|do i have|have i got|is there|are there|anything|any(?: tasks| plans)?|am i (?:free|busy)"),
];
const WHEN_QUESTION = start("когда(?: у меня| мне| будет| я)?|when(?:'s| is| are| do i(?: have)?| am i)?");
const WHEN_FOR_SURE = /^(?:когда (?:у меня|мне|я)|when(?:'s| is| are| do i| am i))(?!\p{L})/u;
const QUESTION_NOISE = words(
  `${LIST_NOUN}|(?:с|по) (?:метк|тег|тэг)\\p{L}*|(?:with|by) (?:the )?tag|tagged(?: as| with)?|сам\\p{L}{2}|какие|есть|что-?(?:нибудь|то|либо)?|еще|осталось|остались|запланирован\\p{L}*|нужно|надо|должен|должна|сделать|делать|заняться|мои|моих|мой|мне|меня|нас|у|я|там|по|на|в|из|все|активн\\p{L}+|открыт\\p{L}+|текущ\\p{L}+|дальше|будет|` +
    "what(?:'s)?|" + 'left|due|scheduled|planned|coming up|next|going on|happening|to do|do|does|have|got|i|me|my|the|a|on|for|in|at|of|is|are|there|any|anything|everything|all|open|active|current|still|out|up|else|today|right now',
);

function askedScope(p: Phrase, clock: Clock): { scope: Scope; date: string | null } {
  if (p.read(OVERDUE, 'command', () => true) || p.read(words('не успел\\p{L}*'), 'command', () => true)) return { scope: 'overdue', date: null };
  if (p.read(words(`${DONE_WORD}|finish|complete|get done|(?:сделал|успел|выполнил|закончил)[аи]?`), 'command', () => true)) return { scope: 'done', date: null };
  if (p.read(words('(?:на |в )?(?:этой |эту )?недел[еюи]|(?:for |on )?this week'), 'date', () => true)) return { scope: 'week', date: null };
  const { date } = readFacts(p, clock);
  if (!date) return { scope: 'open', date: null };
  if (date === clock.today) return { scope: 'today', date: null };
  return date === addDays(clock.today, 1) ? { scope: 'tomorrow', date: null } : { scope: 'date', date };
}

function question(p: Phrase, ctx: ParseContext): Action[] | null {
  const about = p.read(WHEN_QUESTION, 'command', (m) => m[0].trim().replace(/\s+/g, ' '));
  if (about) {
    const query = clean(p.rest);
    if (!keywords(query).length || !(WHEN_FOR_SURE.test(about) || findTargets(ctx.tasks, query).length)) return null;
    return [{ type: 'list', scope: 'open', date: null, query }];
  }
  if (!QUESTIONS.some((re) => p.read(re, 'command', () => true))) return null;
  const { scope, date } = askedScope(p, ctx);
  const priority = PRIORITY.find(([re, which]) => which !== 'normal' && p.read(re, 'priority', () => true))?.[1];
  while (p.read(QUESTION_NOISE, null, () => true));
  const query = clean(p.rest);
  return [{ type: 'list', scope, date, query: keywords(query).length ? query : '', ...(priority && { priority }) }];
}

// ── finding the task a command is about ──────────────────────────────────────

const NOISE_BEFORE = opening(`(?:${TASK_WORD}|про|о|об|the|my|a|an|called|named|about|under|мою|эту|с названием|под названием|из списка|due|for|on)`);
const NOISE_AFTER = closing(`${TASK_WORD}|please|пожалуйста|(?:from|off|in|on) (?:my |the )?(?:list|tasks)|из списка|из задач`);

/** "the submarine task" → "submarine": what is left once the words around the name are gone. */
function clean(said: string): string {
  const p = new Phrase(said);
  while (p.read(NOISE_BEFORE, null, () => true) || p.read(NOISE_AFTER, null, () => true));
  return p.rest.replace(/\s+/g, ' ').replace(/^[\s,.:;!?"-]+|[\s,.:;!?"-]+$/g, '');
}

interface Target {
  ids: string[];
  query: string;
}

/**
 * Tasks a command points at: "everything for today", "all overdue", or one described in words.
 * `dueOnly`: a bare "everything" means what is due by now. "Move everything to tomorrow" must not pull next month closer.
 */
function target(p: Phrase, ctx: ParseContext, pool: readonly KnownTask[], { dueOnly = false } = {}): Target {
  const crowd = new Phrase(p.rest);
  const overdue = crowd.read(OVERDUE, null, () => true);
  if (crowd.read(EVERYTHING, null, () => true) || overdue) {
    const { date } = readFacts(crowd, ctx);
    while (crowd.read(CROWD_NOISE, null, () => true));
    // "Delete all of Anna's documents" is not "delete everything".
    if (crowd.isEmpty) {
      const all = pool.map(asTask);
      const due = all.filter((t) => t.dueDate && t.dueDate <= ctx.today);
      const hits = overdue ? tasksInScope(all, 'overdue', null, ctx) : date ? all.filter((t) => t.dueDate === date) : dueOnly && due.length ? due : all;
      return { ids: hits.map((t) => t.id), query: '' };
    }
  }
  const query = clean(p.rest);
  const hits = findTargets(pool, query);
  if (hits.length) return { ids: hits.map((t) => t.id), query };
  // The date may be part of the description: "delete the Friday meeting".
  const without = new Phrase(p.rest);
  readFacts(without, ctx);
  return { ids: findTargets(pool, clean(without.rest)).map((t) => t.id), query };
}

const asTask = (t: KnownTask): Task => ({
  notes: '', done: false, doneAt: null, createdAt: 0, priority: 'normal', tags: [], repeat: null, repeatFrom: null, ...t,
});

const isOpen = (t: KnownTask) => !t.done;

// ── commands ─────────────────────────────────────────────────────────────────

type Run = (p: Phrase, sure: boolean) => Action[] | null;

/** Tries every verb of a table on a copy of the phrase and keeps what was understood only if it led somewhere. */
function tryVerbs(said: Phrase, verbs: RegExp[], sure: boolean, run: Run): Action[] | null {
  for (const re of verbs) {
    const p = said.slice(0, said.text.length);
    if (!p.read(re, 'command', () => true)) continue;
    const actions = run(p, sure);
    if (!actions) continue;
    said.spans.push(...p.spans);
    return actions;
  }
  return null;
}

/** Where "to Friday at five" begins: the first word after which nothing but a date and a time follows. */
function destination(p: Phrase, clock: Clock): { facts: Facts; at: number; spans: Phrase['spans'] } | null {
  for (const m of p.text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const tail = p.slice(m.index, p.text.length);
    const facts = readFacts(tail, clock, { moving: true });
    tail.read(closing('пожалуйста|please|instead'), null, () => true);
    tail.read(opening('to|for|на'), null, () => true);
    if (!isBlank(facts) && tail.isEmpty) return { facts, at: m.index, spans: tail.spans };
  }
  return null;
}

/** "Move everything from today to tomorrow": the first day says which tasks, the second where to. */
const FROM_DAY = words('(?:с|со|from) (?:(сегодня(?:шнего дня)?|today)|(завтра(?:шнего дня)?|tomorrow)|(вчера(?:шнего дня)?|yesterday)|(понедельника|вторника|среды|четверга|пятницы|субботы|воскресенья|monday|tuesday|wednesday|thursday|friday|saturday|sunday))');

function move(p: Phrase, sure: boolean, shifting: boolean, ctx: ParseContext): Action[] | null {
  const from = p.read(FROM_DAY, 'date', (m) =>
    m[1] ? ctx.today : m[2] ? addDays(ctx.today, 1) : m[3] ? addDays(ctx.today, -1) : readFacts(new Phrase(m[4]!), ctx).date,
  );
  const open = ctx.tasks.filter((t) => isOpen(t) && (!from || t.dueDate === from));
  const away = shifting ? readShift(p) : null;
  const to = away ? null : destination(p, ctx);
  if (to) {
    const what = p.slice(0, to.at);
    while (what.read(PARTICLE, null, () => true));
    const { ids, query } = target(what, ctx, open, { dueOnly: !from });
    if (!ids.length && !(sure && query)) return null;
    p.spans.push(...to.spans);
    return [{ type: 'update', ids, query, set: destinationFields(to.facts, ctx, open.filter((t) => ids.includes(t.id))) }];
  }

  const shift = away ?? readShift(p);
  if (!shift) return null;
  while (p.read(PARTICLE, null, () => true));
  const { ids, query } = target(p, ctx, open, { dueOnly: !from });
  if (!ids.length) return sure && query ? [{ type: 'update', ids, query, set: {} }] : null;
  return open
    .filter((t) => ids.includes(t.id))
    .map((t) => {
      const upcoming = t.dueDate && t.dueDate >= ctx.today;
      const due = shiftDue({ date: upcoming ? t.dueDate! : ctx.today, time: upcoming ? t.dueTime : null }, shift, ctx.now);
      return { type: 'update', ids: [t.id], query, set: { dueDate: due.date, ...(due.time !== t.dueTime && { dueTime: due.time }) } };
    });
}

/** Only what was said changes: "to seven" keeps the day, "to Friday" keeps the hour. */
function destinationFields(facts: Facts, clock: Clock, moved: KnownTask[]): Partial<Draft> {
  const set: Partial<Draft> = {};
  const when = resolveWhen(facts, clock);
  if (facts.rule) set.repeat = when.repeat;
  if (facts.date || facts.moment || facts.rule) set.dueDate = when.dueDate;
  if (facts.time || facts.part || facts.moment) {
    // "At seven" for a task due another day should not depend on what time it is now.
    const elsewhere = !facts.date && moved.length > 0 && moved.every((t) => t.dueDate && t.dueDate > clock.today);
    set.dueTime = elsewhere ? resolveWhen(facts, { today: clock.today, now: '00:00' }).dueTime : when.dueTime;
  }
  return set;
}

function rename(p: Phrase, sure: boolean, ctx: ParseContext): Action[] | null {
  const open = ctx.tasks.filter(isOpen);
  for (const m of p.text.matchAll(words('в|на|to|into|with'))) {
    const { ids, query } = target(p.slice(0, m.index), ctx, open);
    const title = clean(p.rest.slice(m.index + m[0].length));
    if (!title || !ids.length) continue;
    if (!sure && !isBlank(readFacts(new Phrase(title), ctx))) return null; // "change it to Friday"
    return [{ type: 'update', ids: ids.slice(0, 1), query, set: { title: capitalize(title) } }];
  }
  return null;
}

function mark(p: Phrase, ctx: ParseContext): Action[] | null {
  if (p.has(words(DONE_WORD))) return null; // "mark the important meeting as done"
  const priority = PRIORITY.find(([re]) => p.read(re, 'priority', () => true))?.[1];
  if (!priority) return null;
  const sure = p.read(closing('как|as'), null, () => true);
  p.read(closing('в|на|у|для|a|to|the'), null, () => true);
  const { ids, query } = target(p, ctx, ctx.tasks.filter(isOpen));
  return ids.length || (sure && query) ? [{ type: 'update', ids, query, set: { priority } }] : null;
}

function repeat(p: Phrase, ctx: ParseContext): Action[] | null {
  const facts = readFacts(p, ctx);
  if (!facts.rule) return null;
  p.read(closing('repeat'), null, () => true);
  const { ids, query } = target(p, ctx, ctx.tasks.filter(isOpen));
  if (!ids.length) return null;
  const when = resolveWhen(facts, ctx);
  const pinned = facts.date || facts.rule.days.length || facts.monthDay;
  return [{ type: 'update', ids, query, set: { repeat: when.repeat, ...(pinned && { dueDate: when.dueDate }), ...(when.dueTime && { dueTime: when.dueTime }) } }];
}

function clearField(p: Phrase, field: string, ctx: ParseContext): Action[] | null {
  const { ids, query } = target(p, ctx, ctx.tasks.filter(isOpen));
  if (!ids.length) return null;
  const set: Partial<Draft> = /^(?:время|time|due time)/.test(field)
    ? { dueTime: null }
    : /^(?:повтор|repeat|recur)/.test(field)
      ? { repeat: null }
      : /^(?:приор|prior)/.test(field)
        ? { priority: 'normal' }
        : { dueDate: null };
  return [{ type: 'update', ids, query, set }];
}

/** Turns a piece of speech into commands or an answer request. Null means it is a new task. */
export function readCommand(said: Phrase, ctx: ParseContext): Action[] | null {
  const open = ctx.tasks.filter(isOpen);
  const done = ctx.tasks.filter((t) => t.done);

  if (said.read(UNDO, 'command', () => true)) return [{ type: 'undo' }];
  if (said.read(CLEAR_DONE, 'command', () => true)) return [{ type: 'delete', ids: done.map((t) => t.id), query: '' }];

  const attempt = (run: (p: Phrase) => Action[] | null): Action[] | null => {
    const p = said.slice(0, said.text.length);
    const actions = run(p);
    if (actions) said.spans.push(...p.spans);
    return actions;
  };

  const special =
    attempt((p) => question(p, ctx)) ??
    attempt((p) => {
      const field = p.read(CLEAR, 'command', (m) => m[1]!);
      return field ? clearField(p, field, ctx) : null;
    }) ??
    attempt((p) => (p.read(MARK, 'command', () => true) ? mark(p, ctx) : null)) ??
    attempt((p) => (p.read(REPEAT, 'command', () => true) ? repeat(p, ctx) : null));
  if (special) return special;

  const shifting = SHIFTING.test(said.text);
  const table: [{ strong: RegExp[]; weak: RegExp[] }, Run][] = [
    [RENAME, (p, sure) => rename(p, sure, ctx)],
    [MOVE, (p, sure) => move(p, sure, shifting, ctx)],
    [DELETE, (p, sure) => {
      const { ids, query } = target(p, ctx, ctx.tasks);
      return ids.length || (sure && query) ? [{ type: 'delete', ids, query }] : null;
    }],
    [COMPLETE, (p, sure) => {
      p.read(words(DONE_WORD), 'command', () => true);
      const { ids, query } = target(p, ctx, open, { dueOnly: true });
      return ids.length || (sure && query) ? [{ type: 'complete', ids, query }] : null;
    }],
    [REOPEN, (p) => {
      const { ids, query } = target(p, ctx, done);
      return ids.length ? [{ type: 'reopen', ids, query }] : null;
    }],
  ];
  // Unmistakable verbs of every kind first, ambiguous ones only when none of those fits.
  for (const pass of ['strong', 'weak'] as const) {
    for (const [verbs, run] of table) {
      const actions = tryVerbs(said, verbs[pass], pass === 'strong', run);
      if (actions) return actions;
    }
  }
  return null;
}

export const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
