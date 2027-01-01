// Registers public/sw.js, which lets the app open without a connection.

const tellWorker = (urls: string[]): void => {
  void navigator.serviceWorker?.ready.then(({ active }) => active?.postMessage(urls));
};

/** The first visit loads its files before the worker exists, so it has to be told which ones to keep. */
export function workOffline(): void {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').then(
    () => tellWorker(['/', ...performance.getEntriesByType('resource').map((r) => r.name).filter((url) => url.startsWith(`${location.origin}/_next/static/`))]),
    () => {}, // private windows and plain http: the app then simply needs a connection to open
  );
}

/** "/" is a different document after the language has been switched. */
export const refreshOfflinePage = (): void => {
  if (navigator.serviceWorker?.controller) tellWorker(['/']);
};
