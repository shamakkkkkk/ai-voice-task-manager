// Registers public/sw.js, which lets the app open without a connection.

const tellWorker = (urls: string[]): void => {
  void navigator.serviceWorker?.ready.then(({ active }) => active?.postMessage(urls));
};

/** The worker has to be told about everything that was loaded, or asked for, before it took charge: the page and its files. */
export function workOffline(): void {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').then(
    () => {
      tellWorker([...new Set(['/', location.pathname])]);
      new PerformanceObserver((list) => {
        const files = list.getEntries().map((entry) => entry.name).filter((url) => url.startsWith(`${location.origin}/_next/static/`));
        if (files.length) tellWorker(files);
      }).observe({ type: 'resource', buffered: true });
    },
    () => {}, // private windows and plain http: the app then simply needs a connection to open
  );
}

/** "/" is a different document after the language has been switched. */
export const refreshOfflinePage = (): void => {
  if (navigator.serviceWorker?.controller) tellWorker(['/']);
};
