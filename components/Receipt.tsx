'use client';
import type { Clock, Task } from '../lib/types.ts';
import { undo, type Outcome } from '../lib/client/store.ts';
import { addDays } from '../lib/dates.ts';
import { answerTitle, dayText, repeatText, timeText } from '../lib/describe.ts';
import type { Answer } from '../lib/tasks/plan.ts';
import { useWords } from './words.tsx';

const KINDS = ['added', 'updated', 'completed', 'upcoming', 'reopened', 'deleted'] as const;
const SHOWN = 6;

/** The day that the heading of an answer has named already, so that its tasks need not repeat it. */
const askedDay = ({ scope, date, query }: Answer, today: string): string | null =>
  query ? null : scope === 'today' ? today : scope === 'tomorrow' ? addDays(today, 1) : date;

function Facts({ task, today, known }: { task: Task; today: string; known: string | null }) {
  const s = useWords();
  const facts = [
    { kind: 'when', text: task.dueDate && task.dueDate !== known && dayText(task.dueDate, today, s) },
    { kind: 'when', text: task.dueTime && timeText(task.dueTime, s) },
    { kind: 'when', text: repeatText(task.repeat, s) },
    { kind: task.priority, text: task.priority === 'high' ? s.high : task.priority === 'low' && s.low },
    ...task.tags.map((tag) => ({ kind: 'tag', text: `#${tag}` })),
  ].filter(({ text }) => text);
  if (!facts.length) return null;
  return <p className="receipt-facts">{facts.map(({ kind, text }) => <span key={text || kind} data-kind={kind}>{text}</span>)}</p>;
}

interface PartProps {
  heading: string;
  tasks: readonly Task[];
  today: string;
  /** Only the titles, crossed out: these tasks are off the list. */
  gone?: boolean;
  known?: string | null;
}

/** "Added" and under it the tasks that were added. */
function Part({ heading, tasks, today, gone = false, known = null }: PartProps) {
  const s = useWords();
  return (
    <section>
      <h2>{heading}</h2>
      {tasks.length > 0 && (
        <ul>
          {tasks.slice(0, SHOWN).map((task) => (
            <li key={task.id}>
              <span className="receipt-title" data-gone={gone || undefined}>{task.title}</span>
              {!gone && <Facts task={task} today={today} known={known} />}
            </li>
          ))}
          {tasks.length > SHOWN && <li className="receipt-more">{s.say.more(tasks.length - SHOWN)}</li>}
        </ul>
      )}
    </section>
  );
}

/** What was understood and done, with an undo. */
export default function Receipt({ outcome, clock: { today } }: { outcome: Outcome; clock: Clock }) {
  const s = useWords();
  const { summary } = outcome;
  const kinds = KINDS.filter((kind) => summary[kind].length);

  return (
    <div className="receipt" role="status">
      {!kinds.length && !summary.missed.length && !summary.answers.length && !summary.undo && <p>{s.nothingFound}</p>}
      {summary.undo && <p>{summary.undo === 'done' ? s.undone : s.nothingToUndo}</p>}
      {kinds.map((kind) => <Part key={kind} heading={s.did[kind]} tasks={summary[kind]} today={today} gone={kind === 'deleted' || kind === 'completed'} />)}
      {summary.missed.length > 0 && (
        <section>
          <h2>{s.did.missed}</h2>
          <ul>{summary.missed.map((what, i) => <li key={i} className="receipt-title">{what || s.unknownTask}</li>)}</ul>
        </section>
      )}
      {summary.answers.map((answer, i) => <Part key={i} heading={s.say.answer(answer.tasks.length, answerTitle(answer, today, s))} tasks={answer.tasks} today={today} known={askedDay(answer, today)} />)}
      {outcome.undo && <button type="button" className="receipt-undo" onClick={() => undo(outcome.undo!)}>{s.undo}</button>}
    </div>
  );
}
