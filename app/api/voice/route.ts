import { getRepo } from '../../../db/repo.ts';
import { getGemini } from '../../../lib/ai/gemini.ts';
import { HttpError, json, readBody, route } from '../../../lib/server/http.ts';
import { aiWait } from '../../../lib/server/limits.ts';
import { runRecording } from '../../../lib/server/service.ts';
import { ContextSchema } from '../../../lib/tasks/schema.ts';

export const maxDuration = 30;

const LIMIT = 3_000_000; // minutes of compressed speech, and below what a Vercel function accepts

/** What browsers record, under the names Gemini knows. */
const FORMATS: Record<string, string> = {
  'audio/webm': 'audio/webm', 'audio/ogg': 'audio/ogg', 'audio/mp4': 'audio/m4a', 'audio/x-m4a': 'audio/m4a', 'audio/aac': 'audio/aac', 'audio/mpeg': 'audio/mp3', 'audio/wav': 'audio/wav',
};

/** For browsers without speech recognition: the recording is the body, the wall clock comes in the query. */
export const POST = route({ perMinute: 15 }, async (request, { id }) => {
  const type = FORMATS[(request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()];
  if (!type) throw new HttpError(415, 'unsupported_audio');
  const context = ContextSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!context.success) throw new HttpError(400, 'invalid_request');
  const audio = await readBody(request, LIMIT);
  if (!audio.byteLength) throw new HttpError(422, 'nothing_heard');
  if (aiWait(request)) throw new HttpError(503, 'voice_unavailable');
  return json(await runRecording(await getRepo(), id, { data: Buffer.from(audio).toString('base64'), type }, context.data, getGemini()));
});
