import { getRepo } from '../../../../db/repo.ts';
import { json } from '../../../../lib/server/http.ts';
import { waitFor } from '../../../../lib/server/rateLimit.ts';

export const dynamic = 'force-dynamic';

/** Called once a day by Vercel Cron (vercel.json). Vercel sends CRON_SECRET along when it is set. */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401);
  // Harmless without a secret, but there is no reason to let anyone write more often than needed.
  if (waitFor('cron', 2, 60 * 60_000)) return json({ ok: true, skipped: true });
  const days = Number(process.env.COMMAND_LOG_DAYS);
  await (await getRepo()).heartbeat(Date.now(), days > 0 ? days : null);
  return json({ ok: true });
}
