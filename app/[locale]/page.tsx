import App from '../../components/App.tsx';
import type { Locale } from '../../lib/types.ts';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <App locale={locale as Locale} />;
}
