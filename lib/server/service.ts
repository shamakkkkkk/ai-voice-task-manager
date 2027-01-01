// What the server does with a phrase. Routes translate HTTP to these calls, the repo translates them to SQL.
import { randomUUID } from 'node:crypto';
import type { ChangeSet, Task } from '../types.ts';
import type { Repo } from '../../db/repo.ts';
import type { Failure, Gemini } from '../ai/gemini.ts';
import { understand, understandAudio, type Heard, type Recording } from '../nlu/engine.ts';
import { applyChanges, invertChanges } from '../tasks/changes.ts';
import { changedAnything, idsFrom, planActions, type Summary } from '../tasks/plan.ts';
import { LIMITS } from '../limits.ts';
import type { CommandRequest, RequestContext } from '../tasks/schema.ts';
import { HttpError } from './http.ts';

export interface CommandResult {
  tasks: Task[];
  summary: Summary;
  /** Takes back exactly this command. Null when nothing changed. */
  undo: ChangeSet | null;
  heard: Omit<Heard, 'actions'>;
}

async function carryOut(repo: Repo, userId: string, before: Task[], heard: Heard, source: 'voice' | 'text', { today, now, key = randomUUID() }: RequestContext & { key?: string }): Promise<CommandResult> {
  const { actions, ...rest } = heard;
  const { summary, changes } = planActions(before, actions, { today, now, at: Date.now(), newId: idsFrom(key) });
  if (before.length + changes.put.length - changes.remove.length > LIMITS.tasksPerUser) throw new HttpError(409, 'too_many_tasks');
  const { text, engine, model, ms } = heard;
  const tasks = await repo.commit(userId, [changes], { text: text.slice(0, LIMITS.phrase), source, engine, model, ms, actions: actions.length });
  return { tasks, summary, undo: changedAnything(summary) ? invertChanges(before, changes) : null, heard: rest };
}

/** `gemini` is null when there is no key; `blocked` says why it must not be used right now although there is one. */
export async function runPhrase(repo: Repo, userId: string, request: CommandRequest, gemini: Gemini | null, blocked: Failure | null = null): Promise<CommandResult> {
  const before = await repo.tasks(userId);
  const heard = await understand(request.text, { ...request, tasks: before }, blocked ? null : gemini);
  return carryOut(repo, userId, before, { ...heard, fallback: heard.fallback ?? (gemini && blocked) }, request.source, request);
}

export async function runRecording(repo: Repo, userId: string, recording: Recording, context: RequestContext, gemini: Gemini | null): Promise<CommandResult> {
  const before = await repo.tasks(userId);
  const heard = await understandAudio(recording, { ...context, tasks: before }, gemini);
  if (typeof heard === 'string') throw new HttpError(503, 'voice_unavailable');
  if (!heard.text && !heard.actions.length) throw new HttpError(422, 'nothing_heard');
  return carryOut(repo, userId, before, heard, 'voice', context);
}

export async function applySync(repo: Repo, userId: string, changes: ChangeSet[]): Promise<Task[]> {
  const added = changes.reduce((n, c) => n + c.put.length, 0);
  if (added && (await repo.countTasks(userId)) + added > LIMITS.tasksPerUser) {
    // Close to the limit it is worth a second look: some of these may replace others, or be here already.
    const after = changes.reduce<Task[]>(applyChanges, await repo.tasks(userId));
    if (after.length > LIMITS.tasksPerUser) throw new HttpError(409, 'too_many_tasks');
  }
  return repo.commit(userId, changes);
}
