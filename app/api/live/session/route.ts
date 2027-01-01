import { getRepo } from '../../../../db/repo.ts';
import { getGemini, GeminiError } from '../../../../lib/ai/gemini.ts';
import { openLiveSession } from '../../../../lib/live/session.ts';
import { HttpError, json, readJson, route } from '../../../../lib/server/http.ts';
import { ContextSchema } from '../../../../lib/tasks/schema.ts';

export const maxDuration = 30;

/** Prepares a live conversation and hands the browser a short-lived token for it. */
export const POST = route({ perMinute: 6 }, async (request, { id }) => {
  const context = await readJson(request, ContextSchema);
  const gemini = process.env.GEMINI_LIVE === 'off' ? null : getGemini('live');
  if (!gemini) throw new HttpError(503, 'live_unavailable');
  const tasks = await (await getRepo()).tasks(id);
  try {
    return json(await openLiveSession(gemini, { ...context, tasks }));
  } catch (err) {
    if (!(err instanceof GeminiError)) throw err;
    console.warn(`[live] ${err.kind}: ${err.message}`);
    throw new HttpError(503, 'live_unavailable', err.retryAfter);
  }
});
