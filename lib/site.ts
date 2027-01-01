/** Where the app lives, for links in metadata. Vercel sets its own variable while building. */
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const SITE_URL = process.env.SITE_URL ?? (host ? `https://${host}` : 'http://localhost:3000');
