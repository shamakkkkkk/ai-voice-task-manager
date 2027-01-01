import { dbConfig } from '../../../db/client.ts';
import { getRepo } from '../../../db/repo.ts';
import { getGemini } from '../../../lib/ai/gemini.ts';
import { json, route } from '../../../lib/server/http.ts';
import { cookieFor } from '../../../lib/server/user.ts';

/** The first request of every visit: the list, and what this server can do. */
export const GET = route({ perMinute: 120 }, async (request, { id, isNew }) => {
  const tasks = isNew ? [] : await (await getRepo()).tasks(id);
  const ai = getGemini() !== null;
  const server = { ai, live: ai && process.env.GEMINI_LIVE !== 'off', persistent: dbConfig().persistent };
  return json({ tasks, server }, 200, { 'set-cookie': cookieFor(id, request) });
});
