import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import type { Locale } from '../../lib/types.ts';
import { DATE_SCRIPT, HEAD_SCRIPT } from '../../lib/client/early.ts';
import { PAGE_COLORS } from '../../lib/client/theme.ts';
import { STRINGS } from '../../lib/i18n/index.ts';
import { PATHS, SITE_URL } from '../../lib/site.ts';
import { LOCALES } from '../../lib/types.ts';
import { fonts } from '../fonts.ts';
import '../globals.css';

interface Props {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

// Both languages are prerendered; every other address is a 404.
export const dynamicParams = false;
export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = (await params).locale as Locale;
  const { title, description } = STRINGS[locale];
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    applicationName: title,
    alternates: { canonical: PATHS[locale], languages: { ...PATHS, 'x-default': '/' } },
    openGraph: { type: 'website', siteName: title, title, description, url: PATHS[locale], locale: locale === 'ru' ? 'ru_RU' : 'en_US' },
    twitter: { card: 'summary_large_image', title, description },
    appleWebApp: { capable: true, title: 'Voice Tasks' },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: PAGE_COLORS.light },
    { media: '(prefers-color-scheme: dark)', color: PAGE_COLORS.dark },
  ],
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export default async function Layout({ children, params }: Props) {
  const { locale } = await params;
  return (
    // The first script adds attributes to this element, which React must not complain about.
    <html lang={locale} className={fonts} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: DATE_SCRIPT }} />
      </body>
    </html>
  );
}
