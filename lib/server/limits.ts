import { addressOf } from './http.ts';
import { waitFor } from './rateLimit.ts';

const DAY_MS = 86_400_000;

/**
 * The free Gemini quota is shared by all visitors, so nobody gets more than a fair part of it. Beyond that phrases go to
 * the offline parser and everything keeps working. Returns the seconds until AI is available to this visitor again.
 */
export const aiWait = (request: Request): number => waitFor(`ai ${addressOf(request)}`, Number(process.env.AI_DAILY_LIMIT) || 300, DAY_MS);
