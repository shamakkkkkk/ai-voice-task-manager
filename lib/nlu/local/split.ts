// Cuts "call mom, buy cat food and pick up the parcel" into three tasks, and leaves "buy milk and eggs" alone.
import { Phrase, words } from './phrase.ts';
import { DAY_OR_HOUR, HOUR, OPENING_TIME } from './when.ts';

export interface Piece {
  start: number;
  end: number;
  /** Joined to the previous piece by a comma or "and": a day named up front counts for both. */
  joined: boolean;
}

/** A dot after these is not the end of a sentence. */
const ABBREVIATION =
  /(?:^|[^\p{L}])(?:\p{L}|ул|кв|стр|корп|им|пр|просп|пер|пл|обл|руб|коп|тел|др|см|напр|мин|час|сек|тыс|млн|млрд|шт|кг|гр|рис|гл|акад|проф|доц|т\.\s?[дпке]|dr|mr|mrs|ms|prof|st|ave|blvd|rd|apt|no|vs|etc|e\.g|i\.e|approx|inc|ltd|co|jr|sr|dept|fig|vol)$/u;

const SENTENCE_END = /[.!?;\n]+(?=\s|$)/g;
/** "and also", "потом": what follows is a separate thought with its own date. */
const NEW_THOUGHT = words('(?:, )?(?:(?:и|а|and) )?(?:еще|также|потом|затем|после этого|плюс|also|then|plus|after that)');
const JOINT = /\s*,\s*(?:(?:и|а|and)\s+)?|\s+(?:и|а|and)\s+/gu;

const COMMAND_VERB =
  /^(?:удали|убери|сотри|отмени|выкинь|отметь|заверши|закрой|вычеркни|перенеси|отложи|сдвинь|переименуй|напомни|добавь|запиши|создай|поставь|delete|remove|cancel|mark|remind|add|move|reschedule|postpone|snooze|rename)$/;

/** Russian to-dos are infinitives, and those are easy to recognise. These nouns only look like them. */
const RU_INFINITIVE = /(?:[аеиоуыюя]ть|[сз]ть|ти|чь)(?:ся|сь)?$/;
const RU_NOUN =
  /(?:ость|есть|асть|исть)$|^(?:мать|дочь|ночь|печь|речь|путь|сеть|кровать|тетрадь|площадь|память|смерть|шерсть|нефть|гость|лошадь|скатерть|печать|очередь|медь|дети|почти|пути|пять|шесть|девять|десять|треть|четверть|плоть|сети|новости|гости|вести|части|кости|области)$/;
const RU_VERB_ANYWAY = /^(?:(?:по|съ|до|пере)?есть|(?:при|от|за|раз)?нести|(?:с|при|под|пере)есть|(?:по|об|у|за)?честь|про?честь|класть|красть|упасть|попасть|разместить|чистить|почистить|вычистить|навестить|угостить|простить|поместить|выместить|оповестить|известить|пропустить|запустить|опустить|отпустить|выпустить|спустить|допустить|простить|погостить|растить|вырастить|мостить|вставить)$/;

/** English verbs people put on lists. Some double as nouns, so those need an object that starts like one. */
export const EN_VERB = new Set(
  ('buy get pick call ring phone text email mail write send reply answer message ping ask tell invite meet visit see take bring fetch collect ' +
    'drop return give make create build do finish complete start begin prepare submit file fill sign print scan copy read learn study practice ' +
    'review check test fix repair replace install update upgrade back clean wash vacuum sweep mop dust iron fold tidy organize organise sort ' +
    'throw recycle pack unpack move cook bake grill order book reserve schedule plan arrange cancel renew extend pay transfer withdraw deposit ' +
    'donate sell post upload download record edit publish deploy release merge refactor research find look search compare choose decide set put ' +
    'turn close open lock charge feed walk water plant mow trim paint go run swim train stretch exercise meditate sleep wake eat drink try ' +
    'attend join host celebrate watch listen play draft proofread revise translate present share remember confirm follow talk speak help hire ' +
    'apply register enroll track measure weigh cut hang assemble').split(' '),
);
const OFTEN_A_NOUN = new Set(
  'book call text email mail message order plan water plant test check review file copy record present share paint drink play train walk run swim cut track post print display dust iron book answer practice exercise study research release draft update upgrade repair start release help visit watch sleep share try talk ring'.split(' '),
);
const OBJECT_START = /^(?:the|a|an|my|our|your|his|her|their|this|that|these|those|some|all|up|out|off|back|to|for the|mom|mum|dad|mother|father|grandma|grandpa|\d+)$/;

/** Words that carry no task on their own; a piece made only of these is not a task yet. */
const FILLER = new Set(
  ('сегодня завтра послезавтра утром днем вечером ночью надо нужно бы мне пожалуйста напомни добавь запиши ну так и а еще в на к до с ' +
    'today tomorrow tonight morning afternoon evening please remind me to i need have must want the a an and at on by in also then').split(' '),
);

/** How many words of a (folded) text say something about the task itself. */
export const contentWords = (text: string): number => (text.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.has(w)).length;

const isInfinitive = (word: string): boolean => RU_VERB_ANYWAY.test(word) || (RU_INFINITIVE.test(word) && !RU_NOUN.test(word));

/** "Buy milk" can stand alone; "wash, iron and" and "every Tuesday and" cannot. */
const isWhole = (text: string): boolean => {
  const said = (text.replace(DAY_OR_HOUR, ' ').match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.has(w));
  const something = said.some((w, i) => !isInfinitive(w) && !(i === 0 && EN_VERB.has(w)));
  return something && (said.length > 1 || text.search(HOUR) >= 0);
};

const PREPOSITION = /^(?:после|перед|до|для|с|со|без|вместе|или|after|before|with|for|or|without)$/;

function startsTask(p: Phrase, before: string): boolean {
  let timed = false;
  while (p.read(OPENING_TIME, null, () => true)) timed = true;
  const [first = '', second = ''] = p.text.match(/[\p{L}\p{N}'-]+/gu) ?? [];
  // "Dentist at nine and at eleven the bank": an hour each, so they are two things.
  if (timed && first && !PREPOSITION.test(first) && before.search(HOUR) >= 0) return true;
  if (COMMAND_VERB.test(first)) return true;
  if (/[а-я]/.test(first)) return isInfinitive(first);
  if (!EN_VERB.has(first) || !second) return false;
  if (!OFTEN_A_NOUN.has(first)) return true;
  const properNoun = /^\s*[\p{L}'-]+\s+\p{Lu}/u.test(p.rest);
  return properNoun || OBJECT_START.test(second);
}

/** `text` is the folded phrase, `raw` the original; both have the same length. */
export function splitPhrase(text: string, raw: string): Piece[] {
  const cuts: { from: number; to: number; joined: boolean }[] = [];
  for (const m of text.matchAll(SENTENCE_END)) {
    if (m[0] === '.' && ABBREVIATION.test(text.slice(0, m.index))) continue;
    cuts.push({ from: m.index, to: m.index + m[0].length, joined: false });
  }
  for (const m of text.matchAll(NEW_THOUGHT)) cuts.push({ from: m.index, to: m.index + m[0].length, joined: false });
  cuts.sort((a, b) => a.from - b.from);

  // Commas and "and" only separate tasks when a new verb follows and the part before is a task by itself.
  const pieces: Piece[] = [];
  let start = 0;
  let joined = false;
  const close = (end: number) => {
    let from = start;
    let enumerating = joined;
    for (const m of text.slice(start, end).matchAll(JOINT)) {
      const at = start + m.index;
      const next = at + m[0].length;
      const before = text.slice(from, at);
      if (!(enumerating ? contentWords(before) > 0 : isWhole(before)) || !startsTask(new Phrase(raw.slice(next, end)), before)) continue;
      pieces.push({ start: from, end: at, joined });
      from = next;
      joined = true;
      enumerating = true;
    }
    pieces.push({ start: from, end, joined });
  };
  for (const cut of cuts) {
    if (cut.from < start) continue;
    close(cut.from);
    start = cut.to;
    joined = cut.joined;
  }
  close(text.length);
  return pieces.filter((p) => /[\p{L}\p{N}]/u.test(text.slice(p.start, p.end)));
}
