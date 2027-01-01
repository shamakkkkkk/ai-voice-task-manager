'use client';
import { useMemo, useState, type DragEvent } from 'react';
import type { Clock, Task } from '../lib/types.ts';
import { act } from '../lib/client/store.ts';
import { addDays, dayOfWeek } from '../lib/dates.ts';
import { dayText } from '../lib/describe.ts';
import { useWords } from './words.tsx';

const DAYS = 7;
export const DRAG_TYPE = 'application/x-task';

/** The next seven days: which of them are taken, a filter for the list, and a place to drop a task on. */
export default function WeekStrip({ tasks, clock, day, onDay }: { tasks: readonly Task[]; clock: Clock; day: string | null; onDay: (day: string | null) => void }) {
  const s = useWords();
  const [over, setOver] = useState<string | null>(null);
  const days = useMemo(() => {
    const load = new Map<string, number>();
    for (const t of tasks) if (!t.done && t.dueDate) load.set(t.dueDate, (load.get(t.dueDate) ?? 0) + 1);
    return Array.from({ length: DAYS }, (_, i) => addDays(clock.today, i)).map((iso) => ({ iso, load: load.get(iso) ?? 0 }));
  }, [tasks, clock.today]);

  const onDrop = (e: DragEvent, iso: string) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData(DRAG_TYPE);
    const task = tasks.find((t) => t.id === id);
    if (task && task.dueDate !== iso) act([{ type: 'update', ids: [id], query: '', set: { dueDate: iso } }], s.say.updated(1, `${task.title}, ${dayText(iso, clock.today, s)}`));
  };

  return (
    <div className="week" role="group" aria-label={s.days}>
      {days.map(({ iso, load }) => (
        <button
          key={iso}
          type="button"
          className="week-day"
          aria-pressed={day === iso}
          aria-current={iso === clock.today ? 'date' : undefined}
          data-over={over === iso || undefined}
          onClick={() => onDay(day === iso ? null : iso)}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            setOver(iso);
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => onDrop(e, iso)}
        >
          <span>{s.weekStart[(dayOfWeek(iso) + 6) % 7]}</span> <b>{Number(iso.slice(8))}</b>
          <i data-busy={load > 0 || undefined} />
          <span className="unseen">, {s.count(load)}</span>
        </button>
      ))}
    </div>
  );
}
