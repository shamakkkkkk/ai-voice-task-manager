import type { MetadataRoute } from 'next';
import { SITE_URL } from '../lib/site.ts';
import { LOCALES } from '../lib/types.ts';

export default function sitemap(): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(LOCALES.map((locale) => [locale, `${SITE_URL}/${locale}`]));
  return LOCALES.map((locale) => ({ url: `${SITE_URL}/${locale}`, alternates: { languages } }));
}
