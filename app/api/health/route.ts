import { dbConfig, getDb } from '../../../db/client.ts';
import { getGemini } from '../../../lib/ai/gemini.ts';
import { json } from '../../../lib/server/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const gemini = getGemini();
  const { local, persistent } = dbConfig();
  const ai = gemini ? { engine: 'gemini', model: gemini.model, trouble: gemini.trouble } : { engine: 'local' };
  const db = { kind: local ? 'file' : 'turso', persistent };
  try {
    await (await getDb()).$client.execute('SELECT 1');
    return json({ ok: true, ai, db: { ok: true, ...db } });
  } catch (err) {
    console.error('[health] database:', err);
    return json({ ok: false, ai, db: { ok: false, ...db } }, 503);
  }
}
