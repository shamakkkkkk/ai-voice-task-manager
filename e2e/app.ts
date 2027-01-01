// What every test needs: a fixed moment, a voice that is not really there, and short names for parts of the page.
import { expect, test as base, type Locator, type Page } from '@playwright/test';

/** Speech recognition that "hears" `phrase`, word by word, and speech synthesis that only writes down what it would say. */
function installVoice({ phrase, problem, recognition, asks, downloads, refuses }: Voice): void {
  class FakeRecognition extends EventTarget {
    static available = downloads ? () => Promise.resolve('unavailable') : undefined;
    timer: ReturnType<typeof setInterval> | undefined;
    start() {
      if (refuses) throw new DOMException('Switched off in the settings', 'NotAllowedError');
      const error = problem ?? (navigator.onLine ? '' : 'network');
      if (error) {
        this.dispatchEvent(Object.assign(new Event('error'), { error }));
        this.stop();
      } else if (asks) window.allowMicrophone = () => this.hear();
      else setTimeout(() => this.hear(), 30);
    }
    hear() {
      this.dispatchEvent(new Event('start'));
      const words = phrase.split(' ');
      let n = 0;
      this.timer = setInterval(() => {
        if (n === words.length) return;
        n += 1;
        this.dispatchEvent(Object.assign(new Event('result'), { results: [[{ transcript: words.slice(0, n).join(' ') }]] }));
      }, 60);
    }
    stop() {
      clearInterval(this.timer);
      setTimeout(() => this.dispatchEvent(new Event('end')), 20);
    }
    abort() {
      clearInterval(this.timer);
      setTimeout(() => this.dispatchEvent(new Event('end')), 300); // takes a moment in real browsers too
    }
  }
  Object.assign(window, { SpeechRecognition: recognition ? FakeRecognition : undefined, webkitSpeechRecognition: undefined });
  window.spoken = [];
  speechSynthesis.speak = (utterance) => {
    window.spoken.push(utterance.text);
    setTimeout(() => utterance.dispatchEvent(new Event('end')), 150);
  };
}

declare global {
  interface Window {
    spoken: string[];
    allowMicrophone: () => void;
  }
}

interface Voice {
  phrase: string;
  problem?: string;
  recognition: boolean;
  /** The browser asks for the microphone first, and waits for `allowMicrophone()`. */
  asks?: boolean;
  /** Recognition is a model that has to be downloaded, as in Firefox... */
  downloads?: boolean;
  /** ...and that somebody has switched off. */
  refuses?: boolean;
}

export class App {
  readonly page: Page;
  readonly device: Locator;
  readonly board: Locator;
  readonly receipt: Locator;
  readonly composer: Locator;

  constructor(page: Page) {
    this.page = page;
    this.device = page.locator('.device');
    this.board = page.locator('.board');
    this.receipt = page.locator('.receipt');
    this.composer = page.locator('#composer');
  }

  /** Opens the app on Wednesday, 16 September 2026 at 14:20, or right now. */
  async open(path = '/', { now = false, ...voice }: Partial<Voice> & { now?: boolean } = {}): Promise<void> {
    if (!now) await this.page.clock.setFixedTime(new Date('2026-09-16T14:20:00+02:00'));
    await this.page.addInitScript(installVoice, { phrase: '', recognition: true, ...voice });
    await this.page.goto(path);
    await expect(this.board.locator('.skeleton')).toHaveCount(0);
  }

  async type(phrase: string): Promise<void> {
    await this.composer.fill(phrase);
    await this.composer.press('Enter');
    await expect(this.receipt).toBeVisible();
  }

  /** Waits until the app has said this out loud. */
  async says(text: string): Promise<void> {
    await expect.poll(() => this.page.evaluate(() => window.spoken.join(' '))).toContain(text);
  }

  async fillWithExamples(): Promise<void> {
    await this.page.getByRole('button', { name: 'Fill the list with examples' }).click();
    await expect(this.board.locator('.row').first()).toBeVisible();
  }

  group(name: string): Locator {
    return this.board.locator('.group').filter({ has: this.page.getByRole('heading', { name, exact: false }) });
  }

  row(title: string): Locator {
    return this.board.locator('.row').filter({ hasText: title });
  }

  /** Everything done here has reached the server. */
  async saved(): Promise<void> {
    await expect.poll(() => this.page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('tasks:queue:')).length)).toBe(0);
  }
}

export const test = base.extend<{ app: App }>({
  app: async ({ page }, provide) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await provide(new App(page));
    expect(problems, 'errors on the page').toEqual([]);
  },
});
export { expect };
