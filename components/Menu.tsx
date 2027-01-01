'use client';
import { useState } from 'react';
import type { Locale } from '../lib/types.ts';
import { setPrefs, usePrefs } from '../lib/client/prefs.ts';
import { eraseEverything, notify } from '../lib/client/store.ts';
import { readTheme, setTheme, type Theme } from '../lib/client/theme.ts';
import { DownloadIcon, SettingsIcon, TrashIcon } from './icons.tsx';
import Languages from './Languages.tsx';
import { useWords } from './words.tsx';

const THEMES: Theme[] = ['auto', 'light', 'dark'];

function Switch({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="switch" htmlFor={id}>
      <span>{label}<small>{hint}</small></span>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export default function Menu({ onLocale }: { onLocale: (locale: Locale) => void }) {
  const s = useWords();
  const { speak } = usePrefs();
  const [theme, setShownTheme] = useState<Theme>('auto');
  const [sure, setSure] = useState(false);

  return (
    <>
      <button type="button" className="round" popoverTarget="menu" aria-label={s.menu.open} title={s.menu.open}><SettingsIcon /></button>
      <div
        id="menu"
        className="menu"
        popover="auto"
        role="dialog"
        aria-label={s.menu.open}
        onToggle={() => {
          setShownTheme(readTheme());
          setSure(false);
        }}
      >
        <div className="menu-row menu-language">
          <span>{s.menu.language}</span>
          <Languages onLocale={onLocale} />
        </div>
        <div className="menu-row">
          <span id="menu-theme">{s.menu.theme}</span>
          <div className="segments" role="group" aria-labelledby="menu-theme">
            {THEMES.map((t) => <button key={t} type="button" aria-pressed={theme === t} onClick={() => { setTheme(t); setShownTheme(t); }}>{s.menu.themes[t]}</button>)}
          </div>
        </div>
        <Switch id="menu-speak" label={s.menu.speak} hint={s.menu.speakHint} checked={speak} onChange={(on) => setPrefs({ speak: on })} />
        <p className="menu-about">{s.menu.device}</p>
        <a className="menu-item" href="/api/me" download><DownloadIcon />{s.menu.export}</a>
        {sure ? (
          <div className="menu-sure" role="alert">
            <p>{s.menu.eraseSure}</p>
            <button type="button" className="danger" onClick={() => void eraseEverything().catch(() => notify(s.net.failed, { problem: true }))}>{s.menu.eraseYes}</button>
          </div>
        ) : (
          <button type="button" className="menu-item" onClick={() => setSure(true)}><TrashIcon />{s.menu.erase}</button>
        )}
      </div>
    </>
  );
}
