import { LIMITS } from '../limits.ts';

/** "#Work, home  office" typed or said in any way becomes work, home and office. */
export const cleanTags = (tags: readonly string[]): string[] =>
  [...new Set(tags.map((t) => t.trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase().slice(0, LIMITS.tag)).filter(Boolean))].slice(0, LIMITS.tags);

export const splitTags = (text: string): string[] => cleanTags(text.split(/[\s,;]+/));
