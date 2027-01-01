// Scores the phrase engines on the labelled phrases in cases.ts.
//
//   npm run eval                     offline parser, all sets, totals only
//   npm run eval -- --failures       also print what went wrong in the dev set
//   npm run eval -- --engine gemini  the language model (needs GEMINI_API_KEY; slow on purpose, the free tier is rate limited)
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import type { Action } from '../lib/types.ts';
import { createGemini, geminiConfig } from '../lib/ai/gemini.ts';
import { understand } from '../lib/nlu/engine.ts';
import { parsePhrase } from '../lib/nlu/local/index.ts';
import { CASES, CLOCK, SETS, type Case } from './cases.ts';
import { FIXTURES, judge } from './score.ts';

const { values } = parseArgs({
  options: {
    engine: { type: 'string', default: 'local' },
    failures: { type: 'boolean', default: false },
    reveal: { type: 'boolean', default: false }, // also print holdout failures; once you act on them, it stops being a holdout
    pause: { type: 'string', default: '4500' }, // milliseconds between requests to a rate limited model
  },
});

type Engine = (text: string) => Promise<Action[]>;

const engines: Record<string, () => Promise<Engine>> = {
  local: () => Promise.resolve((text) => Promise.resolve(parsePhrase(text, { ...CLOCK, tasks: FIXTURES }).actions)),

  gemini: () => {
    for (const file of ['.env.local', '.env']) if (existsSync(file)) process.loadEnvFile(file);
    const config = geminiConfig();
    if (!config) throw new Error('GEMINI_API_KEY is not set');
    const client = createGemini(config);
    return Promise.resolve(async (text) => {
      for (;;) {
        await sleep(Number(values.pause));
        const heard = await understand(text, { ...CLOCK, timezone: 'Europe/Berlin', tasks: FIXTURES }, client);
        if (heard.engine === 'gemini') return heard.actions;
        if (heard.fallback === 'key' || heard.fallback === 'region') throw new Error(`Gemini refuses to answer: ${heard.fallback}`);
        if (heard.fallback === 'refused') return []; // an unusable answer counts against the model
        await sleep(61_000); // out of quota or overloaded: not the model's fault, so wait and ask again
      }
    });
  },
};

const load = engines[values.engine];
if (!load) throw new Error(`Unknown engine "${values.engine}". There are: ${Object.keys(engines).join(', ')}`);
const engine = await load();
const rows: Record<string, string | number>[] = [];
const totals: Record<string, [number, number]> = {};
const started = performance.now();
let phrases = 0;

for (const set of SETS) {
  for (const [kind, cases] of Object.entries<Case[]>(CASES[set])) {
    let good = 0;
    for (const c of cases) {
      const wrong = judge(c, await engine(c.text));
      phrases += 1;
      if (!wrong) good += 1;
      else if (values.failures && (set === 'dev' || values.reveal)) {
        console.log(`✗ [${set}/${kind}] ${c.text}\n    want ${c.want.map((w) => JSON.stringify(w)).join(' ') || '(nothing)'}\n    got  ${wrong}`);
      }
    }
    const row = (rows.find((r) => r.kind === kind) ?? rows[rows.push({ kind }) - 1])!;
    row[set] = `${good}/${cases.length}`;
    const t = (totals[set] ??= [0, 0]);
    t[0] += good;
    t[1] += cases.length;
  }
}

rows.push({ kind: 'all', ...Object.fromEntries(Object.entries(totals).map(([set, [good, n]]) => [set, `${good}/${n} (${Math.round((good / n) * 100)}%)`])) });
console.table(Object.fromEntries(rows.map(({ kind, ...r }) => [kind, r])));
console.log(`engine: ${values.engine}, ${phrases} phrases, ${((performance.now() - started) / phrases).toFixed(2)} ms each`);
