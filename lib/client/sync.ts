// Keeps the list on this device and the one on the server in step.
//
// Everything a person does becomes a change set and goes into a queue in localStorage first. What they see is always the
// last known server list with the queue applied on top, so the interface never waits for the network, survives a reload
// halfway and works offline. Each change set has its own key: several tabs can add and send without overwriting each other.
import type { ChangeSet, Task } from '../types.ts';
import { applyChanges, isEmpty } from '../tasks/changes.ts';
import { ApiError, type Api, type ServerInfo } from './api.ts';

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
}

export interface Snapshot {
  tasks: Task[];
  waiting: number; // changes the server does not have yet
  online: boolean;
}

interface Deps {
  storage: KeyValue;
  api: Pick<Api, 'load' | 'sync'>;
  /** Runs one thing at a time, across all tabs of this browser. */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>;
  onChange: (snapshot: Snapshot) => void;
  onServer: (server: ServerInfo) => void;
  /** The server refused a change for good and it was taken back. */
  onRejected: (code: string) => void;
}

const LIST = 'tasks:list';
const QUEUE = 'tasks:queue:';
export const isSyncKey = (key: string | null): boolean => key === null || key === LIST || key.startsWith(QUEUE);

const BATCH = 50;

export type Sync = ReturnType<typeof createSync>;

export function createSync({ storage, api, exclusive, onChange, onServer, onRejected }: Deps) {
  let base: Task[] = [];
  let online = true;
  let counter = 0;
  const tab = Math.random().toString(36).slice(2, 8);

  const read = <T>(key: string, fallback: T): T => {
    try {
      return (JSON.parse(storage.get(key) ?? 'null') as T | null) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const queue = () => storage.keys().filter((k) => k.startsWith(QUEUE)).sort().map((key) => ({ key, changes: read<ChangeSet>(key, { put: [], patch: [], remove: [] }) }));
  const view = (): Task[] => queue().reduce<Task[]>((tasks, op) => applyChanges(tasks, op.changes), base);
  const emit = () => onChange({ tasks: view(), waiting: queue().length, online });
  const accept = (tasks: Task[]) => {
    base = tasks;
    online = true;
    storage.set(LIST, JSON.stringify(tasks));
  };

  async function load(): Promise<void> {
    const { tasks, server } = await api.load();
    accept(tasks);
    onServer(server);
  }

  async function sendQueue(): Promise<void> {
    for (let size = BATCH; ; ) {
      const ops = queue().slice(0, size);
      if (!ops.length) return;
      try {
        const tasks = await api.sync(ops.map((op) => op.changes));
        for (const op of ops) storage.remove(op.key);
        accept(tasks);
      } catch (err) {
        if (!(err instanceof ApiError) || err.temporary) throw err;
        // One change nobody will ever accept must not hold up the others: find it by sending one at a time.
        if (ops.length > 1) size = 1;
        else {
          storage.remove(ops[0]!.key);
          onRejected(err.code);
        }
      }
    }
  }

  /** Runs `work` while holding the lock. Returns false when the server cannot be reached; the queue stays for later. */
  const attempt = (work: () => Promise<void>): Promise<boolean> =>
    exclusive(async () => {
      try {
        await work();
        online = true;
        return true;
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        online = err.status !== 0 && online;
        return false;
      } finally {
        emit();
      }
    });

  return {
    /** Shows what this device remembers, without asking anybody. */
    restore(): void {
      base = read<Task[]>(LIST, []);
      emit();
    },

    /** Sends what is waiting and fetches the current list. The list comes first: it also sets the visitor's cookie. */
    refresh: (): Promise<boolean> =>
      attempt(async () => {
        await load();
        await sendQueue();
      }),

    push(changes: ChangeSet): void {
      if (isEmpty(changes)) return;
      const order = `${Date.now().toString(36).padStart(9, '0')}-${String(counter++).padStart(6, '0')}-${tab}`;
      storage.set(QUEUE + order, JSON.stringify(changes));
      emit();
      void attempt(sendQueue);
    },

    /** Lets the server do something with the list, once it has seen everything done here before. */
    async withServer<T extends { tasks: Task[] }>(work: () => Promise<T>): Promise<T> {
      let result: T | undefined;
      let failure: unknown;
      await attempt(async () => {
        try {
          await sendQueue();
          result = await work();
          accept(result.tasks);
        } catch (err) {
          failure = err;
          throw err;
        }
      });
      if (result) return result;
      throw failure;
    },

    /** Another tab changed something. */
    follow(): void {
      base = read<Task[]>(LIST, []);
      emit();
    },

    forget(): void {
      for (const key of storage.keys()) if (isSyncKey(key)) storage.remove(key);
      base = [];
      emit();
    },
  };
}
