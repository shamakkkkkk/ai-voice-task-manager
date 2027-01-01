// Small preferences that belong to this browser.
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type Mode = 'phrase' | 'talk';

export interface Prefs {
  mode: Mode;
  speak: boolean; // answer out loud when spoken to
}

const DEFAULTS: Prefs = { mode: 'phrase', speak: true };

export const usePrefs = create<Prefs>()(
  persist(() => DEFAULTS, {
    // Version 1 kept more under this name, an API key among it: using the same name cleans that up.
    name: 'ai-voice-task-manager:v1',
    version: 3,
    storage: createJSONStorage<Prefs>(() => localStorage),
    skipHydration: true, // the page is prerendered: read after it has mounted, or the markup would not match
    migrate: (old): Prefs => {
      const { voiceReply, speak = voiceReply } = (old ?? {}) as Partial<Prefs> & { voiceReply?: boolean };
      return { ...DEFAULTS, speak: speak ?? DEFAULTS.speak };
    },
  }),
);

export const setPrefs = (prefs: Partial<Prefs>): void => {
  usePrefs.setState(prefs);
};
