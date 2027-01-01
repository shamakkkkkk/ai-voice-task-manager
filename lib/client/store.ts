// The state of the app in the browser, and everything that can happen to it.
import { create } from 'zustand';
import type { Action, ChangeSet, Locale, Task } from '../types.ts';
import { localClock } from '../dates.ts';
import { STRINGS } from '../i18n/index.ts';
import { parsePhrase } from '../nlu/local/index.ts';
import { invertChanges, joinUndos } from '../tasks/changes.ts';
import { changedAnything, idsFrom, planActions, type Summary } from '../tasks/plan.ts';
import { api, ApiError, type Context, type ServerInfo } from './api.ts';
import { createSync, isSyncKey, type KeyValue, type Snapshot, type Sync } from './sync.ts';

/** What came out of a phrase: shown on the card under it. */
export interface Outcome {
  id: number;
  text: string;
  summary: Summary;
  undo: ChangeSet | null;
}

export interface Toast {
  id: number;
  text: string;
  undo?: ChangeSet | null;
  problem?: boolean;
}

interface AppState extends Snapshot {
  locale: Locale;
  /** False until there is something to show, from this device or from the server. */
  ready: boolean;
  server: ServerInfo | null;
  outcome: Outcome | null;
  toast: Toast | null;
}

export const useApp = create<AppState>(() => ({ tasks: [], waiting: 0, online: true, locale: 'en', ready: false, server: null, outcome: null, toast: null }));
const { getState: get, setState: set } = useApp;

export const strings = () => STRINGS[get().locale];
let ids = 0;

// ── wiring to the browser ────────────────────────────────────────────────────

/** localStorage, or plain memory when the browser has it switched off. */
function openStorage(): KeyValue {
  try {
    const probe = 'tasks:probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
  } catch {
    const data = new Map<string, string>();
    return { get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k), keys: () => [...data.keys()] };
  }
  return {
    get: (k) => localStorage.getItem(k),
    set: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        notify(strings().net.failed, { problem: true }); // full
      }
    },
    remove: (k) => localStorage.removeItem(k),
    keys: () => Object.keys(localStorage),
  };
}

/** One request at a time, across all tabs. Browsers offer locks only on secure pages; elsewhere each tab queues for itself. */
let last: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request('tasks', work);
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
}

let sync: Sync | undefined;
const getSync = (): Sync =>
  (sync ??= createSync({
    storage: openStorage(),
    api,
    exclusive,
    onChange: (snapshot) => set(snapshot),
    onServer: (server) => set({ server }),
    onRejected: (code) => notify(code === 'too_many_tasks' ? strings().net.full : strings().net.rejected, { problem: true }),
  }));

/** Starts the app on this page; returns the function that stops it. */
export function boot(): () => void {
  const s = getSync();
  s.restore();
  if (get().tasks.length) set({ ready: true });
  const refresh = () => void s.refresh().then(() => set({ ready: true }));
  refresh();

  const onVisible = () => document.visibilityState === 'visible' && refresh();
  const onStorage = (e: StorageEvent) => isSyncKey(e.key) && s.follow();
  const retry = setInterval(() => (get().waiting || !get().online) && refresh(), 20_000);
  window.addEventListener('online', refresh);
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    clearInterval(retry);
    window.removeEventListener('online', refresh);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

export const context = (): Context => ({ ...localClock(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: get().locale });

/** crypto.randomUUID is missing on plain http pages, such as a self-hosted copy in the local network. */
const newId = (): string =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

// ── undo ─────────────────────────────────────────────────────────────────────

const history: ChangeSet[] = [];

function remember(undo: ChangeSet | null): void {
  if (!undo) return;
  history.push(undo);
  if (history.length > 50) history.shift();
}

export function undo(changes: ChangeSet | undefined = history.at(-1)): void {
  if (!changes) return;
  const at = history.lastIndexOf(changes);
  if (at >= 0) history.splice(at, 1);
  getSync().push(changes);
  const { outcome } = get();
  set({ outcome: outcome?.undo === changes ? null : outcome });
  notify(strings().undone);
}

/** "Undo that", said instead of clicked. Has to happen before the phrase itself is remembered. */
function takeBack(summary: Summary): Summary {
  if (!summary.undo || !history.length) return summary;
  undo();
  return { ...summary, undo: 'done' };
}

// ── things that happen ───────────────────────────────────────────────────────

export function notify(text: string, extra: Omit<Toast, 'id' | 'text'> = {}): void {
  set({ toast: { id: ++ids, text, ...extra } });
}
export const dismiss = (): void => set({ toast: null });

/** Carries out actions right here, without the server. Clicks, offline phrases and live conversations use this. */
export function run(actions: readonly Action[], key = newId()): { summary: Summary; undo: ChangeSet | null } {
  const { tasks } = get();
  const { summary, changes } = planActions(tasks, actions, { ...localClock(), at: Date.now(), newId: idsFrom(key) });
  const back = changedAnything(summary) ? invertChanges(tasks, changes) : null;
  const told = takeBack(summary);
  getSync().push(changes);
  remember(back);
  return { summary: told, undo: back };
}

/** A click with a message that offers to take it back. It replaces the last result: one thing to undo at a time. */
export function act(actions: readonly Action[], message?: string): void {
  const { undo: back } = run(actions);
  clearOutcome();
  if (message && back) notify(message, { undo: back });
}

export function addExamples(tasks: readonly Task[]): void {
  const changes = { put: tasks.map((t) => ({ ...t, id: newId() })), patch: [], remove: [] };
  getSync().push(changes);
  remember(invertChanges(get().tasks, changes));
}

function show(outcome: Omit<Outcome, 'id'>): Outcome {
  const full = { ...outcome, id: ++ids };
  set({ outcome: full, toast: null });
  return full;
}

/**
 * What a live conversation just did. The model makes a call per task, so "call mom and buy bread" arrives in two parts:
 * with `more`, this part joins the card that is there already, and one undo takes back both.
 */
export function showLive(text: string, summary: Summary, back: ChangeSet | null, more: boolean): void {
  const { outcome } = get();
  if (!more || !outcome) return void show({ text, summary, undo: back });
  const { undo: asked, ...lists } = summary;
  const both = Object.fromEntries(Object.entries(lists).map(([kind, items]) => [kind, [...outcome.summary[kind as keyof typeof lists], ...items]])) as typeof lists;
  const undos = [back, outcome.undo].filter((c) => c !== null);
  const joined = undos.length > 1 ? joinUndos(undos[0]!, undos[1]!) : (undos[0] ?? null);
  if (undos.length > 1) history.splice(-2, 2, joined!);
  show({ text, summary: { ...both, undo: asked ?? outcome.summary.undo }, undo: joined });
}

export const clearOutcome = (): void => set({ outcome: null });

/** Understands a phrase with the model on the server, or right here when there is no model or no connection. */
export async function say(text: string, source: 'voice' | 'text'): Promise<Outcome> {
  const { server, online } = get();
  const key = newId();
  if (online && server?.ai) {
    try {
      const { summary, undo: back } = await getSync().withServer(() => api.command(text, source, context(), key));
      const told = takeBack(summary);
      remember(back);
      return show({ text, summary: told, undo: back });
    } catch (err) {
      if (!(err instanceof ApiError) || !err.temporary) throw err;
    }
  }
  const { actions } = parsePhrase(text, { ...localClock(), tasks: get().tasks });
  return show({ text, ...run(actions, key) });
}

/** The same for a recording. Only the server can do this. */
export async function sayAudio(audio: Blob): Promise<Outcome> {
  const { summary, undo: back, heard } = await getSync().withServer(() => api.voice(audio, context()));
  const told = takeBack(summary);
  remember(back);
  return show({ text: heard.text, summary: told, undo: back });
}

export async function eraseEverything(): Promise<void> {
  await api.erase();
  getSync().forget();
  history.length = 0;
  set({ outcome: null });
  notify(strings().menu.erased);
  await getSync().refresh();
}
