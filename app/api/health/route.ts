import { dbConfig } from '../../../db/client.ts';
import { getRepo } from '../../../db/repo.ts';
import { getGemini } from '../../../lib/ai/gemini.ts';
import { json } from '../../../lib/server/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const gemini = getGemini();
  const { local, persistent } = dbConfig();
  const ai = gemini ? { engine: 'gemini', model: gemini.model, trouble: gemini.trouble } : { engine: 'local' };
  const db = { kind: local ? 'file' : 'turso', persistent };
  try {
    const last = await (await getRepo()).lastHeartbeat();
    return json({ ok: true, ai, db: { ok: true, ...db }, dailyJob: last && new Date(last).toISOString() });
  } catch (err) {
    console.error('[health] database:', err);
    return json({ ok: false, ai, db: { ok: false, ...db } }, 503);
  }
}
