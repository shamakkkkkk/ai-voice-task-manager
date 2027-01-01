// Light, dark, or whatever the device says. The choice sits on <html data-theme>; early.ts puts it there before the first paint.

export type Theme = 'auto' | 'light' | 'dark';

/** The same as --page in globals.css. Phones colour their own bars to match it. */
export const PAGE_COLORS = { light: '#ffffff', dark: '#111317' };

export const readTheme = (): Theme => {
  const { theme } = document.documentElement.dataset;
  return theme === 'light' || theme === 'dark' ? theme : 'auto';
};

/** The page has one colour for light devices and one for dark ones; a chosen theme overrules both. */
export function paintBars(): void {
  const theme = readTheme();
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = PAGE_COLORS[theme === 'auto' ? (meta.media.includes('dark') ? 'dark' : 'light') : theme];
  });
}

export function setTheme(theme: Theme): void {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  paintBars();
  try {
    if (theme === 'auto') localStorage.removeItem('theme');
    else localStorage.setItem('theme', theme);
  } catch {
    // Storage may be switched off; the choice then lasts until the next reload.
  }
}
