import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Runs against the production build (`npm run build` first): one copy of the app without a language model, one with a
// stand-in for Gemini. `npx playwright install chromium` downloads a browser, PW_CHANNEL=chrome uses the installed one.
export const PORTS = { plain: 3210, ai: 3211, gemini: 3212 };

const server = (port: number, env: Record<string, string>) => ({
  command: `npx next start -p ${port}`,
  url: `http://localhost:${port}/api/health`,
  env: { DATABASE_URL: `file:${join(tmpdir(), `voice-tasks-e2e-${port}.db`)}`, RATE_LIMIT_PER_MIN: '10000', AI_DAILY_LIMIT: '10000', ...env },
});

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORTS.plain}`,
    channel: process.env.PW_CHANNEL,
    locale: 'en-US',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    contextOptions: { reducedMotion: 'reduce' }, // quicker, and nothing is caught halfway; voice.spec.ts turns it back on once
    // A microphone that beeps, and nobody to ask for permission.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL, viewport: { width: 1280, height: 860 } }, testIgnore: /phone/ },
    { name: 'phone', use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL }, testMatch: /phone|accessibility/ },
  ],
  webServer: [
    { command: 'node e2e/gemini.ts', port: PORTS.gemini },
    server(PORTS.plain, { AI_PROVIDER: 'local' }),
    server(PORTS.ai, { GEMINI_API_KEY: 'not-a-real-key', GEMINI_BASE_URL: `http://127.0.0.1:${PORTS.gemini}`, GEMINI_LIVE: 'off' }),
  ],
});
