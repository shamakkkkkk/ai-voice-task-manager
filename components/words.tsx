'use client';
// The texts of the current language, and the wall clock, for every component that needs them.
import { createContext, useContext, useEffect, useState } from 'react';
import type { Clock } from '../lib/types.ts';
import { localClock } from '../lib/dates.ts';
import { STRINGS, type Strings } from '../lib/i18n/index.ts';

export const WordsContext = createContext<Strings>(STRINGS.en);
export const useWords = (): Strings => useContext(WordsContext);

/** The current day and minute. Null until the page runs in a browser: the prerendered page cannot know either. */
export function useClock(): Clock | null {
  const [clock, setClock] = useState<Clock | null>(null);
  useEffect(() => {
    const tick = () =>
      setClock((old) => {
        const now = localClock();
        return old?.now === now.now && old.today === now.today ? old : now;
      });
    tick();
    const timer = setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return clock;
}
