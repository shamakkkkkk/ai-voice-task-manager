'use client';
import { LazyMotion, MotionConfig } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import type { Locale, Task } from '../lib/types.ts';
import { watchKeys } from '../lib/client/keyboard.ts';
import { checkRecognition } from '../lib/client/listen.ts';
import { refreshOfflinePage, workOffline } from '../lib/client/offline.ts';
import { usePrefs } from '../lib/client/prefs.ts';
import { boot, useApp } from '../lib/client/store.ts';
import { paintBars } from '../lib/client/theme.ts';
import { STRINGS } from '../lib/i18n/index.ts';
import Board from './Board.tsx';
import Editor from './Editor.tsx';
import Recorder from './Recorder.tsx';
import Toasts from './Toasts.tsx';
import { useClock, WordsContext } from './words.tsx';

const loadAnimations = () => import('./animations.ts').then((module) => module.default);

/** Both languages are in the bundle, so switching is instant; the cookie decides what the next visit starts with. */
function rememberLocale(locale: Locale): void {
  document.cookie = `language=${locale}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.lang = locale;
  if (location.pathname !== '/') history.replaceState(null, '', `/${locale}`);
  refreshOfflinePage();
}

export default function App({ locale: first }: { locale: Locale }) {
  const [locale, setLocale] = useState(first);
  const [form, setForm] = useState<{ task: Task | 'new'; day: string | null; turn: number } | null>(null);
  const clock = useClock();

  useEffect(() => {
    useApp.setState({ locale });
    void checkRecognition(STRINGS[locale].speech);
  }, [locale]);
  useEffect(() => {
    void usePrefs.persist.rehydrate();
    paintBars();
    workOffline();
    const stops = [boot(), watchKeys()];
    return () => stops.forEach((stop) => stop());
  }, []);

  // Every opening gets its own number: a form that is still sliding away must not take the next one with it.
  const edit = useCallback((task: Task | 'new', day: string | null = null) => setForm((old) => ({ task, day, turn: (old?.turn ?? 0) + 1 })), []);
  const switchLocale = useCallback((next: Locale) => {
    setLocale(next);
    rememberLocale(next);
  }, []);

  return (
    <WordsContext value={STRINGS[locale]}>
      <LazyMotion features={loadAnimations} strict>
        <MotionConfig reducedMotion="user">
          <main className="app">
            <Recorder clock={clock} />
            <Board clock={clock} onEdit={edit} onLocale={switchLocale} />
          </main>
          <Toasts />
          {form && clock && <Editor key={form.turn} task={form.task} day={form.day} clock={clock} onClose={() => setForm((now) => (now === form ? null : now))} />}
        </MotionConfig>
      </LazyMotion>
    </WordsContext>
  );
}
