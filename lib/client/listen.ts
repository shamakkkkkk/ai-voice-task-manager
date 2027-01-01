// One spoken phrase: from the browser's speech recognition where there is one, otherwise as a recording for the server.
import { openMeter, type Meter } from './audio.ts';

export type MicProblem = 'blocked' | 'missing' | 'unsupported' | 'network' | 'service' | 'failed' | 'insecure' | 'silent';

export type Heard = { text: string } | { audio: Blob } | { problem: MicProblem };

export interface Ear {
  /** Resolves once the phrase is over. */
  heard: Promise<Heard>;
  /** The person says they are done. */
  finish: () => void;
  cancel: () => void;
  level: () => number;
}

export interface ListenOptions {
  lang: string;
  /** While a key is held down, a pause does not end the phrase. */
  held: () => boolean;
  /** From now on somebody is listening. Before that, the browser may be asking for the microphone or fetching a model. */
  onReady: () => void;
  onText: (text: string) => void;
}

interface RecognitionEvent extends Event {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  /** Not in Safari. */
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
}

const SILENCE_MS = 1500; // long enough to breathe, short enough not to wait
const NOTHING_MS = 8000;
const LONGEST_MS = 60_000;

const recognitionClass = (): RecognitionClass | undefined => {
  // Brave keeps the interface but has switched off the service behind it: every attempt ends in a "network" error.
  if ('brave' in navigator) return undefined;
  const w = window as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** Set where recognition starts with a download of 140 MB or more: Firefox does it all on the computer itself. */
let needsDownload = false;
export async function checkRecognition(lang: string): Promise<void> {
  const answer = await recognitionClass()?.available?.({ langs: [lang], processLocally: false }).catch(() => undefined);
  needsDownload = answer === 'unavailable';
}

const PROBLEMS: Record<string, MicProblem> = {
  'not-allowed': 'blocked', 'service-not-allowed': 'unsupported', 'audio-capture': 'missing', network: 'network', 'no-speech': 'silent', 'language-not-supported': 'unsupported',
};

export const micProblem = (err: unknown): MicProblem => {
  const name = err instanceof DOMException ? err.name : '';
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'failed';
};

const MICROPHONE: MediaStreamConstraints = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };

export const openMicrophone = (): Promise<MediaStream> => navigator.mediaDevices.getUserMedia(MICROPHONE);
export const closeStream = (stream: MediaStream): void => stream.getTracks().forEach((t) => t.stop());

/** Chrome on Android repeats earlier words in every new result; elsewhere the results have to be joined. */
export function joinResults(parts: readonly string[]): string {
  let text = '';
  for (const part of parts.map((p) => p.trim())) {
    if (part.toLowerCase().startsWith(text.toLowerCase())) text = part;
    else if (part) text += ` ${part}`;
  }
  return text.trim();
}

const isAndroid = () => /Android/i.test(navigator.userAgent);
/** Only desktop Chromium lets a page watch the microphone while speech recognition is using it, without asking twice. */
const canWatchLevel = () => 'chrome' in window && !matchMedia('(pointer: coarse)').matches && Boolean(navigator.mediaDevices);

function recognise(Class: RecognitionClass, { lang, held, onReady, onText }: ListenOptions): Ear {
  const recognition = new Class();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = !isAndroid();

  let text = '';
  let problem: MicProblem | null = null;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let meter: Meter | null = null;
  let stream: MediaStream | null = null;
  let pulse = 0; // without a meter, every new word makes the picture jump

  const wait = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => (held() ? wait(ms) : recognition.stop()), ms);
  };
  const heard = new Promise<Heard>((resolve) => {
    const close = () => {
      over = true;
      clearTimeout(timer);
      meter?.close();
      if (stream) closeStream(stream);
      resolve(text ? { text } : { problem: problem ?? 'silent' });
    };
    recognition.addEventListener('start', () => {
      onReady();
      wait(NOTHING_MS);
    });
    recognition.addEventListener('result', (e) => {
      const next = joinResults(Array.from((e as RecognitionEvent).results, (r) => r[0]?.transcript ?? ''));
      if (next !== text) pulse = 1;
      text = next;
      onText(text);
      wait(SILENCE_MS);
    });
    recognition.addEventListener('error', (e) => {
      const { error = '' } = e as Event & { error?: string };
      if (error === 'aborted') return;
      problem = PROBLEMS[error] ?? 'failed';
      // With a connection, it is the speech service that does not answer: some browsers have none, some networks block it.
      if (problem === 'network' && navigator.onLine) problem = 'service';
    });
    recognition.addEventListener('end', close);
    try {
      recognition.start();
    } catch {
      problem = 'unsupported'; // switched off in the settings of Firefox; a blocked microphone would be an event
      close();
    }
  });

  if (!over && canWatchLevel()) {
    openMicrophone().then((s) => {
      if (over) return closeStream(s);
      stream = s;
      meter = openMeter(s);
    }, () => {});
  }

  return {
    heard,
    finish: () => recognition.stop(),
    cancel: () => {
      text = '';
      recognition.abort();
    },
    level: () => {
      if (meter) return meter.level();
      pulse *= 0.94;
      return 0.12 + 0.08 * Math.sin(performance.now() / 210) + pulse * 0.6;
    },
  };
}

const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

async function record({ held, onReady }: ListenOptions): Promise<Ear> {
  const stream = await openMicrophone();
  const meter = openMeter(stream);
  const format = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  const recorder = new MediaRecorder(stream, { ...(format && { mimeType: format }), audioBitsPerSecond: 32_000 });
  const chunks: Blob[] = [];
  let cancelled = false;
  const started = performance.now();
  let spokeAt = 0; // 0 as long as nobody has said anything

  const end = () => recorder.state !== 'inactive' && recorder.stop();
  const watch = setInterval(() => {
    const now = performance.now();
    if (meter && meter.level() > 0.12) spokeAt = now;
    // Without a working meter only the person knows when it is over.
    const quiet = meter?.works() && (spokeAt ? now - spokeAt > SILENCE_MS : now - started > NOTHING_MS);
    if ((quiet && !held()) || now - started > LONGEST_MS) end();
  }, 100);

  const heard = new Promise<Heard>((resolve) => {
    recorder.addEventListener('dataavailable', (e) => chunks.push(e.data));
    recorder.addEventListener('stop', () => {
      clearInterval(watch);
      const silent = !spokeAt && meter?.works();
      meter?.close();
      closeStream(stream);
      resolve(cancelled || silent ? { problem: 'silent' } : { audio: new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }) });
    });
  });
  recorder.start();
  onReady();
  return {
    heard,
    finish: () => {
      spokeAt ||= performance.now(); // whoever says "done" has said something, however quietly
      end();
    },
    cancel: () => {
      cancelled = true;
      end();
    },
    level: () => meter?.level() ?? 0.2,
  };
}

/** Set once recognition has turned out to be broken here, as in some installed web apps on iPhones. */
let recognitionFails = false;
export const giveUpOnRecognition = (): void => {
  recognitionFails = true;
};

export type Hearing = 'recognition' | 'recording' | null;

/** How this browser can listen, if at all. `serverHears` is true when the server can make sense of a recording. */
export function hearing(serverHears: boolean): Hearing {
  const records = serverHears && 'MediaRecorder' in window && Boolean(navigator.mediaDevices);
  if (recognitionClass() && !recognitionFails && !(records && needsDownload)) return 'recognition';
  return records ? 'recording' : null;
}

export async function listen(way: Exclude<Hearing, null>, options: ListenOptions): Promise<Ear> {
  if (!window.isSecureContext) throw new DOMException('insecure', 'InsecureError');
  return way === 'recognition' ? recognise(recognitionClass()!, options) : record(options);
}
