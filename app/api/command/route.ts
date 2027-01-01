import { getRepo } from '../../../db/repo.ts';
import { getGemini } from '../../../lib/ai/gemini.ts';
import { aiWait } from '../../../lib/server/limits.ts';
import { json, readJson, route } from '../../../lib/server/http.ts';
import { runPhrase } from '../../../lib/server/service.ts';
import { CommandSchema } from '../../../lib/tasks/schema.ts';

export const maxDuration = 30;

/** A phrase in, the changed list out. */
export const POST = route({ perMinute: Number(process.env.RATE_LIMIT_PER_MIN) || 30 }, async (request, { id }) => {
  const phrase = await readJson(request, CommandSchema);
  return json(await runPhrase(await getRepo(), id, phrase, getGemini(), aiWait(request) ? 'quota' : null));
});
