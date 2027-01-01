import { getRepo } from '../../../db/repo.ts';
import { json, route } from '../../../lib/server/http.ts';
import { cookieFor } from '../../../lib/server/user.ts';

/** Everything stored about the visitor, as a file. */
export const GET = route({ perMinute: 10 }, async (_request, { id }) => {
  const repo = await getRepo();
  const [tasks, phrases] = await Promise.all([repo.tasks(id), repo.phrases(id)]);
  return new Response(JSON.stringify({ tasks, phrases }, null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="tasks.json"', 'cache-control': 'no-store' },
  });
});

/** Erases all of it and forgets the visitor. */
export const DELETE = route({ perMinute: 10 }, async (request, { id }) => {
  await (await getRepo()).forget(id);
  return json({ ok: true }, 200, { 'set-cookie': cookieFor('', request, 0) });
});
