import { getRepo } from '../../../../db/repo.ts';
import { json, readJson, route } from '../../../../lib/server/http.ts';
import { applySync } from '../../../../lib/server/service.ts';
import { SyncSchema } from '../../../../lib/tasks/schema.ts';

/** Clicks, edits, undo and everything done offline arrive here as change sets. */
export const POST = route({ perMinute: 120 }, async (request, { id }) => {
  const { changes } = await readJson(request, SyncSchema);
  return json({ tasks: await applySync(await getRepo(), id, changes) });
});
