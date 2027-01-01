// Numbers as people say them: "20", "двадцать пять", "twenty first", "пяти", "пятого".

const table = (source: string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const row of source.trim().split('\n')) {
    const [n = '', ...forms] = row.trim().split(/\s+/);
    for (const f of forms) out[f] = Number(n);
  }
  return out;
};

const CARDINAL = table(`
  1 один одна одну одного одной one
  2 два две двух двум two
  3 три трех трем three
  4 четыре четырех four
  5 пять пяти five
  6 шесть шести six
  7 семь семи seven
  8 восемь восьми eight
  9 девять девяти nine
  10 десять десяти ten
  11 одиннадцать одиннадцати eleven
  12 двенадцать двенадцати twelve
  13 тринадцать тринадцати thirteen
  14 четырнадцать четырнадцати fourteen
  15 пятнадцать пятнадцати fifteen
  16 шестнадцать шестнадцати sixteen
  17 семнадцать семнадцати seventeen
  18 восемнадцать восемнадцати eighteen
  19 девятнадцать девятнадцати nineteen
  20 двадцать двадцати twenty
  30 тридцать тридцати thirty
  40 сорок сорока forty
  50 пятьдесят пятидесяти fifty
`);

// Russian ordinals are stems plus an ending: перв-ого, перв-ое, перв-ому …
const ORDINAL_RU = table(`
  1 перв
  2 втор
  3 треть
  4 четверт
  5 пят
  6 шест
  7 седьм
  8 восьм
  9 девят
  10 десят
  11 одиннадцат
  12 двенадцат
  13 тринадцат
  14 четырнадцат
  15 пятнадцат
  16 шестнадцат
  17 семнадцат
  18 восемнадцат
  19 девятнадцат
  20 двадцат
  30 тридцат
`);
const ORDINAL_EN = table(`
  1 first
  2 second
  3 third
  4 fourth
  5 fifth
  6 sixth
  7 seventh
  8 eighth
  9 ninth
  10 tenth
  11 eleventh
  12 twelfth
  13 thirteenth
  14 fourteenth
  15 fifteenth
  16 sixteenth
  17 seventeenth
  18 eighteenth
  19 nineteenth
  20 twentieth
  30 thirtieth
`);

const any = (t: Record<string, number>) => Object.keys(t).sort((a, b) => b.length - a.length).join('|');
const RU_ENDING = '(?:ого|его|ое|ее|е|ому|ему|ым|им|ом|ем|ый|ий|ой)';
const TENS = 'двадцать|тридцать|сорок|пятьдесят|twenty|thirty|forty|fifty';

/** A cardinal, up to three digits or up to fifty-nine in words. */
export const NUM = `(?:\\d{1,3}|(?:${TENS})[ -](?:${any(CARDINAL)})|${any(CARDINAL)})`;
/** An ordinal in words, up to thirty-first. */
export const ORD = `(?:(?:(?:двадцать|тридцать) )?(?:${any(ORDINAL_RU)})${RU_ENDING}|(?:(?:twenty|thirty)[ -])?(?:${any(ORDINAL_EN)}))`;

export function toNumber(said: string): number {
  if (/^\d+$/.test(said)) return Number(said);
  let sum = 0;
  for (const word of said.split(/[\s-]+/)) {
    const ru = Object.keys(ORDINAL_RU).find((stem) => new RegExp(`^${stem}${RU_ENDING}$`).test(word));
    sum += CARDINAL[word] ?? ORDINAL_EN[word] ?? (ru ? (ORDINAL_RU[ru] ?? 0) : 0);
  }
  return sum;
}
