'use client';
import type { Locale } from '../lib/types.ts';
import { useWords } from './words.tsx';

const LANGUAGES: [Locale, string][] = [['en', 'English'], ['ru', 'Русский']];

/** On top of the list; on the narrowest phones, which have no room for it there, in the settings with the names written out. */
export default function Languages({ onLocale, short = false }: { onLocale: (locale: Locale) => void; short?: boolean }) {
  const s = useWords();
  return (
    <div className="segments languages" role="group" aria-label={s.menu.language}>
      {LANGUAGES.map(([code, name]) => (
        <button key={code} type="button" lang={code} title={short ? name : undefined} aria-pressed={s.intl.startsWith(code)} onClick={() => onLocale(code)}>{short ? code.toUpperCase() : name}</button>
      ))}
    </div>
  );
}
