import type { Locale } from './types.ts';

/** Where the app lives, for links in metadata. Vercel sets its own variable while building. */
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const SITE_URL = process.env.SITE_URL ?? (host ? `https://${host}` : 'http://localhost:3000');

/** One address per language for search engines and shared links. "/en" works too, but it is the same page as "/". */
export const PATHS: Record<Locale, string> = { en: '/', ru: '/ru' };
