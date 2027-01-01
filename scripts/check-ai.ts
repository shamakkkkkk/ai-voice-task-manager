// Checks the Gemini key from .env.local with two real requests: `npm run check:ai`.
import { existsSync } from 'node:fs';
import { createGemini, geminiConfig, GeminiError, type Failure } from '../lib/ai/gemini.ts';
import { openLiveSession } from '../lib/live/session.ts';
import { understand } from '../lib/nlu/engine.ts';
import { localClock } from '../lib/dates.ts';

const ADVICE: Record<Failure, string> = {
  key: 'Google rejects the key. Create a new one at https://aistudio.google.com/apikey',
  region: 'Gemini is not offered in the country this computer is in. It still works on Vercel, whose servers are elsewhere.',
  quota: 'The free quota is used up for now. Phrases go to the offline parser until it is back.',
  model: 'The model does not exist. Check GEMINI_MODEL.',
  busy: 'Google cannot be reached or is overloaded. Try again in a minute.',
  timeout: 'No answer in time. Try again in a minute.',
  refused: 'The model answered, but not in the expected format.',
  request: 'Google does not accept the request. The API may have changed.',
};

for (const file of ['.env.local', '.env']) if (existsSync(file)) process.loadEnvFile(file);
const config = geminiConfig();
if (!config) {
  console.error('No GEMINI_API_KEY found. Copy .env.example to .env.local and put your key there.');
  process.exit(1);
}

const gemini = createGemini(config);
const input = { ...localClock(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, tasks: [] };
const phrase = 'Завтра в 5 позвонить маме и купить хлеб';

const heard = await understand(phrase, input, gemini);
if (heard.engine === 'gemini') console.log(`✓ ${heard.model} understood “${phrase}” in ${heard.ms} ms:`, heard.actions);
else {
  console.error(`✗ phrases: ${heard.fallback ? ADVICE[heard.fallback] : 'no answer'}`);
  process.exitCode = 1;
}

try {
  await openLiveSession(createGemini(config), { ...input, locale: 'ru' });
  console.log('✓ live conversations are available');
} catch (err) {
  // Not fatal: the app then holds conversations with the browser's own speech recognition and voice.
  console.warn(`– live conversations are not available: ${err instanceof GeminiError ? ADVICE[err.kind] : String(err)}`);
}
