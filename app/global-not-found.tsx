import type { Metadata } from 'next';
import { HEAD_SCRIPT } from '../lib/client/early.ts';
import { fonts } from './fonts.ts';
import './globals.css';

export const metadata: Metadata = { title: '404' };

/** One static page for every wrong address, so it has to speak both languages. */
export default function NotFound() {
  return (
    <html lang="en" className={fonts} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body>
        <main className="lost">
          <h1>404</h1>
          <p>There is nothing at this address.</p>
          <p lang="ru">По этому адресу ничего нет.</p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- this document shares no layout with the app, so there is nothing to navigate within */}
          <a className="primary" href="/">AI Voice Task Manager</a>
        </main>
      </body>
    </html>
  );
}
