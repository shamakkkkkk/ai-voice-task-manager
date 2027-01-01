// Reads dates, times and repeat rules out of a phrase, in Russian and English.
//
// Two steps: `readFacts` collects what was said ("Friday", "at five", "in the evening"), `resolveWhen` turns the facts
// into a date and a time, filling the gaps the way a person would ("at five" is 17:00, "at eight" said after lunch is
// tonight).
import type { Clock } from '../../types.ts';
import { addDays, addMinutes, addMonths, dayOfWeek, endOfMonth, isValidDate, nextWeekday, pad2, startOfWeek, weekdayNextWeek } from '../../dates.ts';
import { firstOccurrence, formatRule, nextOccurrence, type Rule } from '../../tasks/repeat.ts';
import { NUM, ORD, toNumber } from './numbers.ts';
import { opening, words, type Phrase } from './phrase.ts';

type Match = RegExpExecArray;
type Part = 'early' | 'morning' | 'forenoon' | 'lunch' | 'afternoon' | 'evening' | 'tonight' | 'night';

const PART_TIME: Record<Part, string> = {
  early: '07:00', morning: '09:00', forenoon: '11:00', lunch: '13:00', afternoon: '14:00', evening: '19:00', tonight: '20:00', night: '22:00',
};

export type Amount = { minutes: number } | { days: number } | { months: number };

export interface Facts {
  date: string | null;
  today: boolean; // the person said "today", "tonight"
  time: { h: number; m: number; sure: boolean } | null; // sure: morning or evening is beyond doubt
  until: { h: number; m: number; sure: boolean } | null; // "from ten to twelve"
  part: Part | null;
  rule: Rule | null;
  monthDay: number | null; // "the 5th of every month"
  moment: { date: string; time: string } | null; // "in two hours"
  note: string; // worth keeping, but there is no field for it: "2–5 October"
}

export const isBlank = (f: Facts): boolean => !f.date && !f.today && !f.time && !f.part && !f.rule && !f.moment;

// ── vocabulary ───────────────────────────────────────────────────────────────

const RU_DAY = 'понедельник[ау]?|вторник[ау]?|сред[ауые]|четверг[ау]?|пятниц[ауые]|суббот[ауые]|воскресень[еяю]';
const RU_DAYS = 'понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям';
const EN_DAY = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const EN_DAYS = 'mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays';
const SHORT_DAY = 'пн|вт|ср|чт|пт|сб|вс|mon|tues?|wed|thur?s?|fri|sat|sun';
const DAY_STARTS = [/^(?:во?с|sun)/, /^(?:по?н|mon)/, /^(?:вт|tue)/, /^(?:ср|wed)/, /^(?:че?т|thu)/, /^(?:пя?т|fri)/, /^(?:су?б|sat)/];
const dayIndex = (word: string): number => DAY_STARTS.findIndex((re) => re.test(word));
const daysIn = (said: string): number[] => said.split(/[^\p{L}]+/u).map(dayIndex).filter((d) => d >= 0);
const listOf = (day: string): string => `(?:${day})(?:(?:, (?:и |and )?| и | and )(?:${day}))*`;

const EN_MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const RU_MONTH = 'янв(?:ар[яьею])?|фев(?:рал[яьею])?|мар(?:т[аеу]?)?|апр(?:ел[яьею])?|ма[йяею]|июн[яьею]?|июл[яьею]?|авг(?:уст[аеу]?)?|сент?(?:ябр[яьею])?|окт(?:ябр[яьею])?|ноя(?:бр[яьею])?|дек(?:абр[яьею])?';
const MONTH = `${RU_MONTH}|${EN_MONTH}`;
const MONTH_STARTS = [/^(?:янв|jan)/, /^(?:фев|feb)/, /^(?:мар|mar)/, /^(?:апр|apr)/, /^(?:ма[йяею]|may)/, /^(?:июн|jun)/, /^(?:июл|jul)/, /^(?:авг|aug)/, /^(?:сен|sep)/, /^(?:окт|oct)/, /^(?:ноя|nov)/, /^(?:дек|dec)/];
const monthIndex = (word: string): number => MONTH_STARTS.findIndex((re) => re.test(word));

const EVERY = '(?:кажд(?:ый|ую|ое|ые|ого|ые)|every|each)';
const UNIT = 'минут\\p{L}*|мин|час\\p{L}*|ч|дн\\p{L}+|день|сут\\p{L}+|недел\\p{L}+|месяц\\p{L}*|год\\p{L}*|лет|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?';
/** A preposition that may lead a date in. */
const BY = '(?:(?:(?:due|starting|beginning|начиная|не позднее|не позже) )?(?:на|к|ко|до|в|во|с|со|от|после|on|by|before|until|till|from|for|since|after|due|starting) )?(?:the )?';
/** One that may lead a time in. */
const AT = '(?:в|во|к|ко|до|около|после|с|на|at|by|around|about|before|until|till|from|for|after|@)';
const HALF_DAY = 'утра|вечера|дня|ночи|am|pm|in the morning|in the afternoon|in the evening|at night';
/** Adverbs that are also adjectives: "take pills daily", but not "send the daily report". */
const ALONE = '(?=\\s*(?:$|[,.;:!?]|(?:at|on|in|by|from|starting|в|на|с|до)\\s))';

// ── how long ─────────────────────────────────────────────────────────────────

function scale(n: number, unit: string): Amount {
  if (/^(?:мин|min)/.test(unit)) return { minutes: Math.round(n) };
  if (/^(?:час|ч$|hour|hr)/.test(unit)) return { minutes: Math.round(n * 60) };
  if (/^(?:дн|ден|сут|day)/.test(unit)) return { days: Math.round(n) };
  if (/^(?:нед|week)/.test(unit)) return { days: Math.round(n * 7) };
  if (/^(?:мес|month)/.test(unit)) return { months: Math.round(n) };
  return { months: Math.round(n * 12) };
}

const EXTRA_MINUTES = `(?:(?: и| and)? (${NUM}) (?:минут\\p{L}*|мин|minutes?|mins?))?`;
const withMinutes = (amount: Amount, extra: string | undefined): Amount =>
  extra && 'minutes' in amount ? { minutes: amount.minutes + toNumber(extra) } : amount;

const AMOUNTS: [string, (m: Match) => Amount][] = [
  ['(?:полчаса|пол часа|(?:a )?half (?:an )?hour)', () => ({ minutes: 30 })],
  ['(?:час с половиной|an hour and a half)', () => ({ minutes: 90 })],
  [`полтор[аы] (${UNIT})`, (m) => scale(1.5, m[1]!)],
  [`(${NUM}) (?:с половиной|and a half) (${UNIT})`, (m) => scale(toNumber(m[1]!) + 0.5, m[2]!)],
  [`(\\d+)[.,](\\d)\\s*(${UNIT})`, (m) => scale(Number(`${m[1]}.${m[2]}`), m[3]!)],
  [`(?:пар[уы]|(?:a )?couple(?: of)?) (${UNIT})`, (m) => scale(2, m[1]!)],
  [`(?:несколько|a few) (${UNIT})`, (m) => scale(3, m[1]!)],
  [`(${NUM})\\s*(${UNIT})${EXTRA_MINUTES}`, (m) => withMinutes(scale(toNumber(m[1]!), m[2]!), m[3])],
  [`(?:an?|one) (${UNIT})${EXTRA_MINUTES}`, (m) => withMinutes(scale(1, m[1]!), m[2])],
  [`(час|минуту|день|сутки|неделю|месяц|год)${EXTRA_MINUTES}`, (m) => withMinutes(scale(1, m[1]!), m[2])],
];

const amounts = (before: string, after = ''): [RegExp, (m: Match) => Amount][] =>
  AMOUNTS.map(([source, value]) => [words(`${before}${source}${after}`), value]);

const FROM_NOW = [...amounts('(?:через|спустя|в течение|in|within) '), ...amounts('', ' from now')];
const SHIFT = [...amounts('(?:на|by|for|back|back by|forward by|ahead by|another|еще на) '), ...amounts('', ' (?:later|earlier|позже|раньше|back)')];
const EARLIER = words('раньше|earlier|forward|пораньше');

/** "for an hour", "на неделю", "two days earlier": how far to move a task. */
export function readShift(p: Phrase): Amount | null {
  const sign = p.has(EARLIER) ? -1 : 1;
  for (const [re, value] of SHIFT) {
    const amount = p.read(re, 'time', value);
    if (!amount) continue;
    p.read(EARLIER, 'time', () => true);
    if ('minutes' in amount) return { minutes: sign * amount.minutes };
    return 'days' in amount ? { days: sign * amount.days } : { months: sign * amount.months };
  }
  return null;
}

// ── how often ────────────────────────────────────────────────────────────────

type Repeat = Pick<Facts, 'rule' | 'monthDay' | 'part'>;
const every = (freq: Rule['freq'], interval = 1, days: number[] = [], extra: Partial<Repeat> = {}): Repeat => ({
  rule: { freq, interval, days }, monthDay: null, part: null, ...extra,
});

function everyUnit(n: number, unit: string): Repeat | null {
  if (n < 1 || n > 99) return null;
  if (/^(?:дн|ден|сут|day)/.test(unit)) return every('DAILY', n);
  if (/^(?:нед|week)/.test(unit)) return every('WEEKLY', n);
  if (/^(?:мес|month)/.test(unit)) return every('MONTHLY', n);
  if (/^полгода/.test(unit)) return every('MONTHLY', 6);
  if (/^(?:кварт|quarter)/.test(unit)) return every('MONTHLY', 3 * n);
  if (/^(?:год|лет|year)/.test(unit)) return every('YEARLY', n);
  return null;
}

const PART_WORD: [RegExp, Part][] = [
  [/^(?:утр|morn)/, 'morning'], [/^after/, 'afternoon'], [/^(?:веч|even)/, 'evening'], [/^(?:ноч|night)/, 'night'],
];
const partOf = (word: string): Part | null => PART_WORD.find(([re]) => re.test(word))?.[1] ?? null;
const monthDay = (said: string): Repeat | null => {
  const day = toNumber(said);
  return day >= 1 && day <= 31 ? every('MONTHLY', 1, [], { monthDay: day }) : null;
};

const REPEATS: [RegExp, (m: Match) => Repeat | null][] = [
  [words(`${EVERY} (утро|вечер|ночь|morning|afternoon|evening|night)|по (утрам|вечерам|ночам)`), (m) => every('DAILY', 1, [], { part: partOf((m[1] ?? m[2])!) })],
  [words(`${EVERY} (?:буд\\p{L}+|рабочий|week|work|working|business)\\s*(?:день|days?)?|по (?:будням|будним дням|рабочим дням)|в (?:будни|рабочие дни|будние дни)|(?:on )?weekdays|с понедельника по пятницу|monday (?:to|through) friday`), (m) => (/week$/.test(m[0]) ? null : every('WEEKLY', 1, [1, 2, 3, 4, 5]))],
  [words(`${EVERY} (?:выходн\\p{L}+|weekend)|по выходным|on weekends|weekends`), () => every('WEEKLY', 1, [6, 0])],
  [words(`(?:каждое|каждого) (\\d{1,2}|${ORD})(?:-?(?:е|го|ое))? числ[оа]|(?:\\p{L}{1,2} )?(\\d{1,2}|${ORD})(?:-?го)? числ[оа] каждого месяца`), (m) => monthDay((m[1] ?? m[2])!)],
  [words(`(?:on )?the (\\d{1,2}|${ORD})(?:st|nd|rd|th)? (?:day )?of (?:every|each|the) month(?!\\p{L})|(?:every|each) month on the (\\d{1,2}|${ORD})(?:st|nd|rd|th)?|(?:every|each) (\\d{1,2})(?:st|nd|rd|th)(?: of the month)?`), (m) => (/of the month/.test(m[0]) && !m[3] ? null : monthDay((m[1] ?? m[2] ?? m[3])!))],
  [words(`${EVERY} (?:втор(?:ой|ую|ое)|other|second) (${UNIT})`), (m) => everyUnit(2, m[1]!)],
  [words(`${EVERY} (?:втор(?:ой|ую|ое)|other|second) (${RU_DAY}|${EN_DAY})`), (m) => every('WEEKLY', 2, daysIn(m[1]!))],
  [words(`${EVERY} (?:(${NUM}|пар[уы]|few|couple of) )?(${UNIT})`), (m) => everyUnit(m[1] ? (/^(?:пар|couple)/.test(m[1]) ? 2 : m[1] === 'few' ? 3 : toNumber(m[1])) : 1, m[2]!)],
  [words(`раз в (?:(${NUM}) )?(${UNIT}|полгода|квартал)`), (m) => everyUnit(m[1] ? toNumber(m[1]) : 1, m[2]!)],
  [words(`once (?:a|an|per|every|each) (?:(${NUM}) )?(${UNIT}|quarter)`), (m) => everyUnit(m[1] ? toNumber(m[1]) : 1, m[2]!)],
  [words(`${EVERY} (${listOf(`${RU_DAY}|${EN_DAY}`)})|по (${listOf(RU_DAYS)})|(?:on )?(${listOf(EN_DAYS)})`), (m) => every('WEEKLY', 1, daysIn((m[1] ?? m[2] ?? m[3])!))],
  [words(`ежедневно|каждодневно|everyday${ALONE}|daily${ALONE}`), () => every('DAILY')],
  [words(`еженедельно|weekly${ALONE}`), () => every('WEEKLY')],
  [words(`ежемесячно|monthly${ALONE}`), () => every('MONTHLY')],
  [words(`ежеквартально|quarterly${ALONE}`), () => every('MONTHLY', 3)],
  [words(`ежегодно|yearly${ALONE}|annually`), () => every('YEARLY')],
];

// ── which day ────────────────────────────────────────────────────────────────

const YEAR = '(?:,? (\\d{4})(?: г(?:од\\p{L}*)?\\.?)?)?';
const NTH = '(?:-?(?:го|е|ое|му|ого|ому|st|nd|rd|th))?';
const DAY_MONTH = words(`${BY}(\\d{1,2}|${ORD})${NTH} (?:of )?(${MONTH})\\.?${YEAR}`);
const MONTH_DAY = words(`${BY}(${EN_MONTH})\\.? (?:the )?(\\d{1,2}|${ORD})(?:st|nd|rd|th)?${YEAR}`);
const ISO = words(`${BY}(\\d{4}-\\d{2}-\\d{2})`);
const NUMERIC = words(`${BY}(\\d{1,2})([./])(\\d{1,2})(?:\\2(\\d{4}|\\d{2}))?`);
const DAY_NUMBER = words(`${BY}(\\d{1,2}|${ORD})${NTH} числ[ауо]|(?:до|к|на|с|после) (\\d{1,2})-?(?:го|му|ое|е)|(?:до|к|на|с|после) (${ORD})(?=\\s*(?:$|[,.;!?]))`);
const NOT_A_DAY = 'avenue|ave|street|st|floor|century|anniversary|birthday|grade|time|day|week|place|edition|version|row|chapter|hole|half|quarter|attempt|draft|season|episode|round|one|person|graders?';
const THE_NTH = words(`(?:on|by|before|until|till|from|for|due|after) the (?:(\\d{1,2})(?:st|nd|rd|th)|(${ORD}))(?!\\s+(?:${NOT_A_DAY})(?!\\p{L}))`);

function nextYearly(year: number | null, month: number, day: number, today: string): string | null {
  const make = (y: number) => `${y}-${pad2(month + 1)}-${pad2(day)}`;
  if (year) return isValidDate(make(year)) ? make(year) : null;
  const thisYear = Number(today.slice(0, 4));
  for (const y of [thisYear, thisYear + 1, thisYear + 2, thisYear + 3, thisYear + 4]) if (isValidDate(make(y)) && make(y) >= today) return make(y);
  return null;
}

function nextMonthly(day: number, from: string): string | null {
  if (day < 1 || day > 31) return null;
  for (let i = 0; i < 12; i++) {
    const month = addMonths(`${from.slice(0, 7)}-01`, i).slice(0, 7);
    const iso = `${month}-${pad2(day)}`;
    if (isValidDate(iso) && iso >= from) return iso;
  }
  return null;
}

/** "15.10" and "3/14". Prices, versions and "at 10.30" look the same, so the surroundings have to agree. */
function numericDate(m: Match, text: string, today: string): string | null {
  const [said, a = '', separator, b = '', y] = m;
  if (/^(?:в|во|at)\s/.test(said) && Number(b) % 5 === 0 && Number(b) < 60 && Number(a) < 24) return null; // a time
  if (/^\s*(?:руб|р\.|₽|\$|€|£|%|процент|percent|кг|км|г\s|м\s|литр|л\s|kg|km|usd|eur|dollar|bucks|x\d|[.,]\d)/.test(text.slice(m.index + said.length))) return null;
  if (/(?:верси\p{L}*|version|v|глав\p{L}*|chapter|section|пункт\p{L}*|\$|€|£|на сумму|by)\s*$/u.test(text.slice(0, m.index))) return null;
  if (separator === '.' && b.length < 2 && !y) return null;
  const american = separator === '/' && !/[а-я]/.test(text) && Number(a) <= 12;
  const [day, month] = american ? [Number(b), Number(a)] : [Number(a), Number(b)];
  if (month < 1 || month > 12) return null;
  return nextYearly(y ? Number(y.length === 2 ? `20${y}` : y) : null, month - 1, day, today);
}

/** The last working day of the week; once that has passed, Sunday. */
const endOfWeek = (today: string): string => {
  const friday = addDays(startOfWeek(today), 4);
  return today <= friday ? friday : addDays(startOfWeek(today), 6);
};
const weekend = (today: string): string => ([0, 6].includes(dayOfWeek(today)) ? today : nextWeekday(today, 6));
const firstOfNextMonth = (today: string): string => addMonths(`${today.slice(0, 7)}-01`, 1);

const RELATIVE: [RegExp, (today: string) => string][] = [
  [words(`${BY}(?:послезавтра|day after tomorrow)|after tomorrow`), (t) => addDays(t, 2)],
  [words(`${BY}(?:завтра(?:шн\\p{L}+(?: (?:день|дня|дню))?)?|tomorrow|tmrw?)`), (t) => addDays(t, 1)],
  [words('(?:на|в) (?:следующ\\p{L}+) выходн\\p{L}+|next weekend'), (t) => weekdayNextWeek(t, 6)],
  [words('(?:на|в|к) (?:эт\\p{L}+ |ближайш\\p{L}+ )?выходн\\p{L}+|(?:this|on the|at the|over the|for the|by the|during the) weekend'), weekend],
  [words('(?:до|к|в|на) конц[ауе] (?:этой |текущей )?недели|на этой неделе|(?:(?:by|before|at|until) )?(?:the )?end of (?:the |this )?week|this week|eow'), endOfWeek],
  [words('(?:до|к|в) конц[ауе] (?:этого |текущего )?месяца|(?:(?:by|before|at|until) )?(?:the )?end of (?:the |this )?month|eom'), endOfMonth],
  [words('(?:до|к|в) конц[ауе] (?:этого |текущего )?года|до нового года|(?:(?:by|before|at|until) )?(?:the )?end of (?:the |this )?year'), (t) => `${t.slice(0, 4)}-12-31`],
  [words('в следующем месяце|next month'), firstOfNextMonth],
  [words('в следующем году|next year'), (t) => `${Number(t.slice(0, 4)) + 1}-01-01`],
];
const TODAY = words(`${BY}(?:сегодня(?:шн\\p{L}+(?: (?:день|дня|дню))?)?|today)|(?:до|к|в) конц[ауе] дня|(?:(?:by|before) )?(?:the )?end of (?:the )?day|eod`);
const NEXT_WEEK = words('(?:на|в|к) (?:следующ\\p{L}+|той|будущ\\p{L}+) недел\\p{L}+|(?:(?:by|for|during|sometime) )?next week');
const WEEKDAY = words(`${BY}(?:(следующ\\p{L}+|будущ\\p{L}+|ближайш\\p{L}+|эт[уоа]т?|next|this|coming|following) )?(${RU_DAY}|${EN_DAY})`);
const WEEKDAY_SHORT = words(`(?:в|во|к|до|на|on|by|this|until|till|before) (${SHORT_DAY})|(next) (${SHORT_DAY})`);
const IN_MONTH = words(`(?:в|к|до|in|by|before|until|till) (${MONTH})`);

function weekday(m: Match, today: string, nextWeek: boolean): string | null {
  const [said, which = '', name = ''] = m;
  const bare = said === name;
  // "среда" and friends without a preposition are nouns unless they open the phrase like a heading.
  if (bare && /^(?:среда|среды|среде|пятница|пятницы|пятнице|суббота|субботы|субботе)$/.test(name) && m.index > 0) return null;
  if (/^в\s+среде$/.test(said)) return null; // "in the environment"
  const day = dayIndex(name);
  if (nextWeek || /^(?:следующ|будущ|next|following)/.test(which)) return weekdayNextWeek(today, day);
  if (/^(?:эт|this)/.test(which) && dayOfWeek(today) === day) return today;
  return nextWeekday(today, day);
}

// ── what time ────────────────────────────────────────────────────────────────

type Time = NonNullable<Facts['time']>;

function toTime(h: number, m: number, half: string | undefined, sure = false): Time | null {
  if (h > 24 || m > 59 || (half && h > 12)) return null;
  if (!half) return { h: h % 24, m, sure: sure || h > 12 || h === 0 };
  if (/^(?:утра|am|in the morning)$/.test(half)) return { h: h % 12, m, sure: true };
  if (/^(?:ночи|at night)$/.test(half)) return { h: h === 12 ? 0 : h >= 8 ? h + 12 : h, m, sure: true };
  return { h: h === 12 ? 12 : h + 12, m, sure: true };
}
const hourOf = (said: string): number => (said === 'час' ? 1 : toNumber(said));
/** "half past", "quarter to": minutes before or after a full hour. */
const around = (hour: number, minutes: number, half?: string): Time | null =>
  minutes >= 0 ? toTime(hour, minutes, half) : toTime(hour === 1 ? 12 : hour - 1, 60 + minutes, half);

const HALF = `(?:\\s*(${HALF_DAY}))?`;
const OCLOCK = "(?:\\s*(?:час(?:ов|а|у|ам)?|ч|o'clock))?";
/** Words after a number that make it a quantity: "by 5 people", "в 5 магазинах". */
const COUNTED =
  '(?!\\s*(?:[.,:]\\d|%|раз|штук|шт|числ|минут|мин|дн|день|недел|месяц|год|лет|процент|кг|км|метр|литр|руб|доллар|евро|человек|людей|класс|этаж|подъезд|кабинет|квартир|корпус|пик(?!\\p{L})|times|items?|people|persons?|pcs|minutes?|mins?|days?|weeks?|months?|years?|dollars|bucks|percent|km|kg|miles?|degrees|st(?!\\p{L})|nd(?!\\p{L})|rd(?!\\p{L})|th(?!\\p{L})|\\p{L}{3,}(?:ах|ях|ов|ев)(?!\\p{L})))';

// с 14:00 до 15:30, from 2 to 3pm, 10:00-11:00. The start is when the task is due, the end goes to the notes.
const SAID_CLOCK = `(\\d{1,2})(?::(\\d{2}))?${HALF}`;
const RANGES = [
  words(`(?:с|со|from|between) ${SAID_CLOCK} (?:до|по|to|till|until|and) ${SAID_CLOCK}(?: часов)?(?!\\s*(?:${MONTH}|числ))`),
  words(`(?:${AT} )?(\\d{1,2}):(\\d{2})${HALF} ?- ?(\\d{1,2}):(\\d{2})${HALF}`),
];
function timeRange(m: Match): { from: Time; until: Time } | null {
  const [, h1, m1, half1, h2, m2, half2] = m;
  // "from 2 to 3pm" is all afternoon, "from 11 to 1pm" is not
  const borrowed = half1 ?? (half2 && Number(h1) < Number(h2) ? half2 : undefined);
  const from = toTime(Number(h1), Number(m1 ?? 0), borrowed);
  const until = toTime(Number(h2), Number(m2 ?? 0), half2);
  if (!from || !until) return null;
  // "From nine to five" and "from nine to 18:00" can only start in the morning.
  if (from.h > until.h || (until.sure && from.h + 12 > until.h)) from.sure = true;
  return { from, until };
}
const DATE_RANGE = words(`(?:с|со|from) (\\d{1,2}) (?:по|до|to|till|until|through) (\\d{1,2}) (${MONTH})|(${EN_MONTH}) (\\d{1,2}) ?(?:-|to|through|until) ?(\\d{1,2})(?!:)`);

const TIMES: [RegExp, (m: Match, p: Phrase) => Time | null][] = [
  // 17:45, at 5:30, в 6:40 утра
  [words(`(?:${AT}\\s*)?(\\d{1,2}):(\\d{2})${HALF}`), (m) => toTime(Number(m[1]), Number(m[2]), m[3], m[1]!.startsWith('0'))],
  // в 17-45, в 10.30, в 17 ч 45 мин, в 10 30
  [words(`(?:в|во|к|до|с|после|at|by) (\\d{1,2})(?:[.-]|\\s*ч(?:ас\\p{L}*)?\\.?\\s*|\\s+)([0-5]\\d)(?:\\s*мин\\p{L}*)?${HALF}${COUNTED}`), (m) => (Number(m[2]) % 5 ? null : toTime(Number(m[1]), Number(m[2]), m[3]))],
  // полвосьмого, в половине восьмого, half past seven
  [words(`(?:${AT} )?(?:пол[ -]?|половин[ауеы] )(${ORD})${HALF}`), (m) => around(toNumber(m[1]!), -30, m[2])],
  [words(`(?:${AT} )?half (?:past )?(${NUM})${HALF}`), (m) => around(toNumber(m[1]!), 30, m[2])],
  // без четверти пять, без десяти восемь
  [words(`(?:${AT} )?без (четверти|${NUM})(?: минут\\p{L}*)? (${NUM}|час)${HALF}`), (m) => around(hourOf(m[2]!), -(m[1] === 'четверти' ? 15 : toNumber(m[1]!)), m[3])],
  // четверть пятого, десять минут шестого
  [words(`(?:${AT} )?(четверть|(${NUM}) минут\\p{L}*) (${ORD})${HALF}`), (m) => around(toNumber(m[3]!), (m[2] ? toNumber(m[2]) : 15) - 60, m[4])],
  // quarter to five, ten past six
  [words(`(?:(${AT}) )?(?:a )?(quarter|(${NUM})( minutes?)?) (past|after|to|before|till) (${NUM})${HALF}`), (m) => {
    const minutes = m[3] ? toNumber(m[3]) : 15;
    if (m[3] && !m[4] && (!/^(?:at|by|around|about)$/.test(m[1] ?? '') || minutes % 5)) return null; // "9 to 5" is a schedule
    return around(toNumber(m[6]!), /past|after/.test(m[5]!) ? minutes : -minutes, m[7]);
  }],
  // 5 вечера, в два часа дня, 9am, 10 at night. "На 3 дня" and "на 2 ночи" are durations.
  [words(`(?:(${AT}) )?(${NUM}|час)(\\s*(?:час(?:ов|а)?|ч|o'clock))?\\s*(${HALF_DAY})`), (m) => {
    if (/^(?:дня|ночи)$/.test(m[4]!) && !m[3] && m[2] !== 'час' && !/^(?:в|во|к|до|около|после|с)$/.test(m[1] ?? '')) return null;
    return toTime(hourOf(m[2]!), 0, m[4]);
  }],
  [words('(?:(?:в|к|до|at|by|around|before) )?(полдень|полудню|полудня|noon|midday)'), () => ({ h: 12, m: 0, sure: true })],
  [words('(?:(?:в|к|до|at|by|around|before) )?(полночь|полуночи|midnight)'), () => ({ h: 0, m: 0, sure: true })],
  // в семь тридцать, at five thirty
  [words(`${AT} (${NUM}) (ноль ноль|десять|пятнадцать|двадцать|тридцать|сорок(?: пять)?|пятьдесят|ten|fifteen|twenty|thirty|forty(?:[ -]five)?|fifty)${HALF}${COUNTED}`), (m) => toTime(toNumber(m[1]!), m[2] === 'ноль ноль' ? 0 : toNumber(m[2]!), m[3])],
];

const BARE_HOUR = words(`(?:в|во|к|до|около|после|at|by|around|before|until|till|after) (${NUM}|час)${OCLOCK}${COUNTED}`);
/** "Move it to five": only when a task is being moved, otherwise "на пять" and "for five" count something. */
const BARE_HOUR_TO = words(`(?:на|to|for) (${NUM})${OCLOCK}${COUNTED}`);

const NAMED_DAY = `${BY}(?:${RU_DAY}|${EN_DAY}|послезавтра|завтра|сегодня|tomorrow|today|tonight)|утром|днем|вечером`;
const NAMED_HOUR = `(?:в|к|at|by|around) (?:\\d{1,2}[:.]\\d{2}|${NUM})${OCLOCK}${HALF}${COUNTED}`;
/** "…, on Friday at six …": a day or an hour that opens the next thought. */
export const OPENING_TIME = opening(`${NAMED_DAY}|${NAMED_HOUR}`);
export const HOUR = words(NAMED_HOUR);
export const DAY_OR_HOUR = words(`(?:${EVERY} )?(?:${NAMED_DAY})|${NAMED_HOUR}`);

function bareHour(m: Match, p: Phrase): Time | null {
  if (/(?:км|раз|миль)\s*$/.test(p.text.slice(0, m.index))) return null; // "60 км в час"
  const after = p.rest.slice(m.index + m[0].length);
  if (/^\s+[a-z]{3,}s(?![a-z])/.test(after)) return null; // "look at 3 apartments"
  return toTime(hourOf(m[1]!), 0, undefined);
}

/** Nobody sets an alarm for half past six in the evening or books a table for eight in the morning. */
const MORNING_THING = words('будильник\\p{L}*|проснуться|разбуди\\p{L}*|встать|подъем|завтрак\\p{L}*|пробежк\\p{L}*|alarm|wake(?: me)? up|get up|breakfast|morning run');
const EVENING_THING = words('ужин\\p{L}*|поужинать|столик\\p{L}*|кино|театр\\p{L}*|концерт\\p{L}*|вечеринк\\p{L}*|спектакл\\p{L}*|dinner|supper|table for|movies?|cinema|theat(?:er|re)|concert|party|drinks');

const AFTER_DAY = `(?<=(?:today|tomorrow|${EN_DAY})\\s)`;
const PARTS: [RegExp, Part][] = [
  [words('рано утром|с утра пораньше|early in the morning|early morning'), 'early'],
  [words('поздно вечером|late (?:at night|in the evening|tonight)'), 'night'],
  [words(`утром|утречком|с утра|(?:на|к|под) утро|(?:in the|this) morning|${AFTER_DAY}morning`), 'morning'],
  [words('до обеда|before lunch'), 'forenoon'],
  [words(`(?<!с\\s)днем|после обеда|(?:in the|this) afternoon|after lunch|${AFTER_DAY}afternoon`), 'afternoon'],
  [words('(?:в|к) обеду?|в обеденный перерыв|at lunch(?:time)?'), 'lunch'],
  [words(`вечером|вечерком|(?:на|к|под) вечеру?|(?:in the|this|by) evening|${AFTER_DAY}evening`), 'evening'],
  [words('tonight'), 'tonight'],
  [words(`ночью|на ночь|перед сном|at night|before bed(?:time)?|${AFTER_DAY}night`), 'night'],
];

// ── putting it together ──────────────────────────────────────────────────────

const moved = ({ today, now }: Clock, amount: Amount): { date: string; time: string | null } => {
  if ('minutes' in amount) return addMinutes({ today, now }, amount.minutes);
  return { date: 'days' in amount ? addDays(today, amount.days) : addMonths(today, amount.months), time: null };
};

/** Moves a task that is due at `from` by `amount`. A task without a time stays without one, unless hours are added. */
export function shiftDue(from: { date: string; time: string | null }, amount: Amount, now: string): { date: string; time: string | null } {
  const to = moved({ today: from.date, now: from.time ?? now }, amount);
  return { date: to.date, time: to.time ?? from.time };
}

/** Collects everything the phrase says about time and blanks it out. `moving` also accepts "to five", "на пять". */
export function readFacts(p: Phrase, clock: Clock, { moving = false } = {}): Facts {
  const { today } = clock;
  const facts: Facts = { date: null, today: false, time: null, until: null, part: null, rule: null, monthDay: null, moment: null, note: '' };

  for (const [re, value] of REPEATS) {
    const hit = p.read(re, 'repeat', value);
    if (hit) {
      Object.assign(facts, hit);
      break;
    }
  }

  for (const [re, value] of FROM_NOW) {
    const amount = p.read(re, 'time', value);
    if (!amount) continue;
    const to = moved(clock, amount);
    if (to.time) facts.moment = { date: to.date, time: to.time };
    else facts.date = to.date;
    break;
  }

  facts.date ??= p.read(DATE_RANGE, 'date', (m) => {
    facts.note = m[0].trim();
    return nextYearly(null, monthIndex((m[3] ?? m[4])!), Number(m[1] ?? m[5]), today);
  });
  facts.date ??=
    p.read(ISO, 'date', (m) => (isValidDate(m[1]) ? m[1] : null)) ??
    p.read(DAY_MONTH, 'date', (m) => nextYearly(m[3] ? Number(m[3]) : null, monthIndex(m[2]!), toNumber(m[1]!), today)) ??
    p.read(MONTH_DAY, 'date', (m) => nextYearly(m[3] ? Number(m[3]) : null, monthIndex(m[1]!), toNumber(m[2]!), today)) ??
    p.read(DAY_NUMBER, 'date', (m) => nextMonthly(toNumber((m[1] ?? m[2] ?? m[3])!), today)) ??
    p.read(THE_NTH, 'date', (m) => nextMonthly(toNumber((m[1] ?? m[2])!), today)) ??
    p.read(NUMERIC, 'date', (m) => numericDate(m, p.text, today));

  for (const re of RANGES) {
    const range = facts.time ? null : p.read(re, 'time', timeRange);
    if (range) Object.assign(facts, { time: range.from, until: range.until });
  }
  for (const [re, value] of TIMES) {
    facts.time ??= p.read(re, 'time', (m) => value(m, p));
  }
  for (const [re, part] of PARTS) {
    if (p.read(re, 'time', () => true)) {
      facts.part ??= part;
      if (part === 'tonight') facts.today = true;
    }
  }

  // Every mention is consumed; the first one decides.
  const nextWeek = p.read(NEXT_WEEK, 'date', () => true) ?? false;
  for (const re of [WEEKDAY, WEEKDAY_SHORT]) {
    const day = p.read(re, 'date', (m) =>
      re === WEEKDAY ? weekday(m, today, nextWeek) : m[2] ? weekdayNextWeek(today, dayIndex(m[3]!)) : nextWeek ? weekdayNextWeek(today, dayIndex(m[1]!)) : nextWeekday(today, dayIndex(m[1]!)),
    );
    facts.date ??= day;
  }
  for (const [re, value] of RELATIVE) {
    const day = p.read(re, 'date', () => value(today));
    facts.date ??= day;
  }
  if (p.read(TODAY, 'date', () => true)) facts.today = true;
  if (nextWeek) facts.date ??= weekdayNextWeek(today, 1);
  facts.date ??= p.read(IN_MONTH, 'date', (m) => nextYearly(null, monthIndex(m[1]!), 1, today));

  facts.time ??= p.read(BARE_HOUR, 'time', (m) => bareHour(m, p));
  if (moving) facts.time ??= p.read(BARE_HOUR_TO, 'time', (m) => bareHour(m, p));
  if (facts.time && !facts.time.sure && !facts.part) {
    const { h } = facts.time;
    if (h >= 4 && p.has(MORNING_THING)) facts.time.sure = true;
    else if (h >= 6 && h <= 9 && p.has(EVENING_THING)) facts.part = 'evening';
  }
  if (facts.today) facts.date ??= today;
  return facts;
}

/** Later facts win, piece by piece: "tomorrow at five, no, on Friday" keeps the five. */
export const correct = (before: Facts, after: Facts): Facts => ({
  date: after.date ?? after.moment?.date ?? before.date,
  today: after.date || after.moment ? after.today : before.today,
  time: after.time ?? (after.part || after.moment ? null : before.time),
  part: after.part ?? (after.time || after.moment ? null : before.part),
  rule: after.rule ?? before.rule,
  monthDay: after.monthDay ?? before.monthDay,
  moment: after.moment ?? (after.date || after.time ? null : before.moment),
  until: after.time ? after.until : before.until,
  note: after.note || before.note,
});

const hhmm = (h: number, m: number): string => `${pad2(h % 24)}:${pad2(m)}`;

/** Decides between morning and evening when the person did not say. */
function clockTime({ time, part, date, today, rule }: Facts, clock: Clock): string | null {
  if (!time) return part && PART_TIME[part];
  const { h, m, sure } = time;
  if (sure || h > 12) return hhmm(h, m);
  if (part === 'evening' || part === 'tonight') return hhmm(h === 12 ? 0 : h + 12, m);
  if (part === 'night') return hhmm(h === 12 ? 0 : h >= 8 ? h + 12 : h, m);
  if (part === 'afternoon' || part === 'lunch') return hhmm(h <= 6 ? h + 12 : h, m);
  if (part) return hhmm(h, m);
  if (h <= 6) return hhmm(h + 12, m); // nobody plans things for five in the morning without saying so
  const isToday = !rule && (today || !date || date === clock.today);
  // "At eight" said after eight in the morning means tonight.
  if (h <= 9 && isToday && hhmm(h, m) <= clock.now && hhmm(h + 12, m) > clock.now) return hhmm(h + 12, m);
  return hhmm(h, m);
}

export interface When {
  dueDate: string | null;
  dueTime: string | null;
  repeat: string | null;
}

/** What to write down next to the task: "14:00–15:30". */
export function notesOf({ until, note }: Facts, { dueTime }: When): string {
  if (!until || !dueTime) return note;
  const end = hhmm(until.h, until.m);
  return `${dueTime}–${!until.sure && end <= dueTime ? hhmm(until.h + 12, until.m) : end}`;
}

export function resolveWhen(facts: Facts, clock: Clock): When {
  const { rule, moment, monthDay } = facts;
  const repeat = rule && formatRule(rule);
  if (moment) return { dueDate: moment.date, dueTime: moment.time, repeat };

  let dueTime = clockTime(facts, clock);
  let dueDate = facts.date;
  const ahead = !dueTime || dueTime > clock.now;
  const start = ahead ? clock.today : addDays(clock.today, 1);

  if (!dueDate) {
    if (monthDay) dueDate = nextMonthly(monthDay, start);
    else if (rule) dueDate = firstOccurrence(rule, start);
    else if (dueTime) dueDate = start;
  } else if (dueDate === clock.today && facts.today && dueTime && !ahead) {
    // "Tonight" said late in the evening is still tonight; "today at one in the morning" is after midnight.
    if (!facts.time) dueTime = null;
    else if (dueTime < '05:00') dueDate = addDays(dueDate, 1);
  } else if (rule?.days.length) {
    dueDate = firstOccurrence(rule, dueDate);
  } else if (rule && dueDate < clock.today) {
    dueDate = nextOccurrence(rule, dueDate, addDays(clock.today, -1));
  }
  return { dueDate, dueTime: dueDate ? dueTime : null, repeat };
}
