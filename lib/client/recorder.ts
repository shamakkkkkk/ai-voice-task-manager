// The recorder: one button that listens, understands and answers. Two ways to use it: a single phrase, or a conversation.
import { create } from 'zustand';
import { spoken } from '../describe.ts';
import { localClock } from '../dates.ts';
import { ApiError } from './api.ts';
import { chime, hush, speak } from './audio.ts';
import { startLive, type Talk } from './live.ts';
import { giveUpOnRecognition, hearing, listen, micProblem, type Ear, type Heard, type MicProblem } from './listen.ts';
import { usePrefs, setPrefs, type Mode } from './prefs.ts';
import { clearOutcome, context, notify, run, say, sayAudio, showLive, strings, useApp, type Outcome } from './store.ts';

export type Phase = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

interface RecorderState {
  phase: Phase;
  heard: string;
  reply: string;
  problem: string | null;
}

export const useRecorder = create<RecorderState>(() => ({ phase: 'idle', heard: '', reply: '', problem: null }));
const { getState: get, setState: set } = useRecorder;

let ear: Ear | null = null;
let talk: Talk | null = null;
let keyHeld = false;
/** Every start and stop gets a new number, so that whatever finishes late can tell that nobody is waiting for it. */
let turn = 0;

/** Loudness for the picture, 0 to 1. A synthetic voice and the examples cannot be measured, so theirs is made up. */
export function loudness(): number {
  if (talk) return talk.level();
  if (ear) return ear.level();
  const { phase } = get();
  const now = performance.now();
  return phase === 'speaking' || phase === 'listening' ? 0.35 + 0.25 * Math.sin(now / 130) * Math.sin(now / 370) : 0;
}

const fail = (problem: string): void => set({ phase: 'idle', problem });
const micText = (problem: MicProblem): string => (problem === 'silent' ? strings().nothingHeard : strings().mic[problem]);

const serverHears = (): boolean => navigator.onLine && (useApp.getState().server?.ai ?? false);
/** Why nobody can listen here, neither the browser nor the server. */
const deaf = (): MicProblem | null =>
  hearing(serverHears()) ? null : !window.isSecureContext ? 'insecure' : navigator.onLine ? 'unsupported' : 'network';
/** Recognition that will not work the next time either. */
const BROKEN: readonly MicProblem[] = ['service', 'unsupported'];

const errorText = (err: unknown): string => {
  const { net } = strings();
  if (!(err instanceof ApiError)) return net.failed;
  if (err.code === 'too_many_tasks') return net.full;
  if (err.code === 'nothing_heard') return strings().nothingHeard;
  if (err.code === 'voice_unavailable') return net.noVoice;
  return err.status === 429 ? net.slow : err.status === 0 ? strings().mic.network : net.failed;
};

const replyTo = ({ summary }: Outcome): string => spoken(summary, localClock().today, strings()) || strings().nothingFound;

// ── one phrase ───────────────────────────────────────────────────────────────

/** Opens the ear and waits for one phrase. Falls back to a recording when recognition is broken in this browser. */
async function hear(mine: number): Promise<Heard> {
  const way = hearing(serverHears());
  if (!way) return { problem: deaf() ?? 'unsupported' };
  // Between two turns of a conversation this takes a moment, which is not worth a message.
  const slow = setTimeout(() => turn === mine && set({ phase: 'connecting' }), 400);
  const ready = (state: Partial<RecorderState> = {}) => {
    clearTimeout(slow);
    if (turn === mine) set({ phase: 'listening', ...state });
  };
  let opened: Ear;
  try {
    opened = await listen(way, { lang: strings().speech, held: () => keyHeld, onReady: ready, onText: (heard) => ready({ heard, reply: '' }) });
  } catch (err) {
    clearTimeout(slow);
    return { problem: window.isSecureContext ? micProblem(err) : 'insecure' };
  }
  if (turn !== mine) {
    opened.cancel();
    return { problem: 'silent' };
  }
  ear = opened;
  const heard = await opened.heard;
  clearTimeout(slow);
  if (ear === opened) ear = null; // a cancelled one reports back when the next may be listening already
  if ('problem' in heard && BROKEN.includes(heard.problem) && way === 'recognition' && serverHears()) {
    giveUpOnRecognition();
    if (turn === mine && hearing(true)) return hear(mine);
  }
  return heard;
}

async function understand(heard: { text: string } | { audio: Blob }, source: 'voice' | 'text'): Promise<Outcome> {
  set({ phase: 'thinking' });
  const outcome = 'text' in heard ? await say(heard.text, source) : await sayAudio(heard.audio);
  set({ heard: outcome.text });
  return outcome;
}

async function onePhrase(): Promise<void> {
  const mine = ++turn;
  hush();
  clearOutcome();
  set({ phase: 'connecting', heard: '', reply: '', problem: null });
  const why = deaf();
  if (why) return fail(micText(why));
  const { speak: aloud } = usePrefs.getState();
  if (aloud) chime();
  const heard = await hear(mine);
  if (turn !== mine) return;
  if ('problem' in heard) return fail(micText(heard.problem));
  try {
    const outcome = await understand(heard, 'voice');
    if (turn !== mine) return;
    if (aloud) {
      set({ phase: 'speaking' });
      await speak(replyTo(outcome), strings().speech);
    }
    if (turn === mine) set({ phase: 'idle' });
  } catch (err) {
    if (turn === mine) fail(errorText(err));
  }
}

/** A typed phrase. Nobody who types expects an answer out loud. */
export async function submit(text: string): Promise<boolean> {
  const phrase = text.trim();
  if (!phrase || get().phase === 'thinking') return false;
  if (talk || ear) stop();
  const mine = ++turn;
  hush();
  clearOutcome();
  set({ heard: phrase, reply: '', problem: null });
  try {
    await understand({ text: phrase }, 'text');
    if (turn === mine) set({ phase: 'idle' });
    return true;
  } catch (err) {
    if (turn === mine) fail(errorText(err));
    return false;
  }
}

/** Plays an example as if somebody was saying it. */
export async function perform(text: string): Promise<void> {
  if (get().phase !== 'idle') return;
  const mine = ++turn;
  clearOutcome();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  set({ phase: 'listening', heard: '', reply: '', problem: null });
  const words = text.split(/(?<=\s)/);
  for (let i = 1; i <= words.length && !calm; i++) {
    set({ heard: words.slice(0, i).join('') });
    await new Promise((r) => setTimeout(r, 90 + words[i - 1]!.length * 14));
    if (turn !== mine) return;
  }
  set({ phase: 'idle' });
  await submit(text);
}

// ── conversation ─────────────────────────────────────────────────────────────

const GOODBYE = /^\s*(?:(?:нет|всё|все|спасибо|это всё|хватит|стоп|пока|достаточно|ничего|больше ничего|no|nope|stop|thanks|thank you|that's (?:all|it)|bye|goodbye|nothing(?: else)?)[\s,.!]*)+$/i;

/** Without the live model: listen, do, answer, listen again. */
async function takeTurns(mine: number): Promise<void> {
  const { talk: words, speech } = strings();
  const tell = async (text: string) => {
    set({ phase: 'speaking', reply: text });
    await speak(text, speech);
  };
  const why = deaf();
  if (why) return fail(micText(why)); // do not ask what cannot be answered
  await tell(words.hello);
  for (let silent = 0; turn === mine && silent < 2; ) {
    set({ heard: '' });
    const heard = await hear(mine);
    if (turn !== mine) return;
    if ('problem' in heard) {
      if (heard.problem !== 'silent') return fail(micText(heard.problem));
      silent += 1;
      continue;
    }
    silent = 0;
    try {
      const outcome = 'text' in heard && GOODBYE.test(heard.text) ? null : await understand(heard, 'voice');
      if (turn !== mine) return;
      if (outcome && !GOODBYE.test(outcome.text)) {
        await tell(`${replyTo(outcome)} ${words.again}`);
        continue;
      }
      if (outcome) clearOutcome(); // a recording becomes words on the server, where a goodbye is a phrase without a task
      await tell(words.bye);
      break;
    } catch (err) {
      if (turn === mine) fail(errorText(err));
      return;
    }
  }
  if (turn === mine) set({ phase: 'idle' });
}

async function conversation(): Promise<void> {
  const mine = ++turn;
  hush();
  clearOutcome();
  set({ phase: 'connecting', heard: '', reply: '', problem: null });
  const { server, online } = useApp.getState();
  if (server?.live && online && window.isSecureContext && 'RTCPeerConnection' in window) {
    let sameBreath = false; // whether the phrase that was heard last has led to something already
    try {
      const live = await startLive(context(), {
        onPhase: (phase) => turn === mine && set({ phase }),
        onHeard: (heard) => {
          sameBreath = false;
          if (turn === mine) set({ heard, reply: '' });
        },
        onReply: (reply) => turn === mine && set({ reply }),
        onActions: (actions) => {
          const { summary, undo } = run(actions);
          showLive(get().heard, summary, undo, sameBreath);
          sameBreath = true;
          return summary;
        },
        onEnd: (reason) => {
          talk = null;
          if (turn !== mine) return;
          if (reason !== 'failed') return set({ phase: 'idle', problem: reason === 'lost' ? strings().talk.lost : null });
          notify(strings().talk.basic);
          void takeTurns(mine);
        },
      });
      if (turn !== mine) return live.stop();
      talk = live;
      set({ phase: 'listening' });
      return;
    } catch (err) {
      if (turn !== mine) return;
      if (err instanceof DOMException && micProblem(err) !== 'failed') return fail(micText(micProblem(err)));
      notify(strings().talk.basic);
    }
  }
  await takeTurns(mine);
}

// ── the button ───────────────────────────────────────────────────────────────

/** Stops whatever is going on and throws away what was not finished. */
export function stop(): void {
  turn += 1;
  ear?.cancel();
  talk?.stop();
  ear = talk = null;
  hush();
  set({ phase: 'idle' });
}

export function press(): void {
  const { phase } = get();
  const { mode } = usePrefs.getState();
  if (phase === 'idle') void (mode === 'talk' ? conversation() : onePhrase());
  else if (mode === 'phrase' && phase === 'listening' && ear) ear.finish();
  // A phrase that is being carried out cannot be stopped halfway, but a conversation can be left at any moment.
  else if (mode === 'talk' || phase !== 'thinking') stop();
}

/** The space bar: a tap works like the button, holding it down talks for as long as it is held. */
let pressedAt = 0;
export function keyDown(): void {
  if (keyHeld) return;
  keyHeld = true;
  pressedAt = performance.now();
  press();
}
export function keyUp(): void {
  if (!keyHeld) return;
  keyHeld = false;
  // Whoever lets go before anybody is listening, to allow the microphone for example, has not said anything yet.
  if (performance.now() - pressedAt > 500 && usePrefs.getState().mode === 'phrase' && get().phase === 'listening') ear?.finish();
}

export function setMode(mode: Mode): void {
  if (get().phase !== 'idle') stop();
  set({ heard: '', reply: '', problem: null });
  clearOutcome();
  setPrefs({ mode });
}
