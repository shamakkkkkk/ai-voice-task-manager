'use client';
import { m, useIsPresent } from 'motion/react';
import { memo, useState, type Ref } from 'react';
import type { Action, Clock, Task } from '../lib/types.ts';
import { act } from '../lib/client/store.ts';
import { addDays, isOverdue } from '../lib/dates.ts';
import { dayShort, dayText, repeatText, timeText } from '../lib/describe.ts';
import { CheckIcon, NoteIcon, RepeatIcon, TodayIcon, TomorrowIcon, TrashIcon } from './icons.tsx';
import { DRAG_TYPE } from './WeekStrip.tsx';
import { useWords } from './words.tsx';

interface Props {
  task: Task;
  clock: Clock;
  /** Whether the heading above already says which day it is. */
  dated: boolean;
  onEdit: (task: Task) => void;
  ref?: Ref<HTMLLIElement>;
}

/** The row under the keyboard focus is about to go: hand the focus to its neighbour instead of losing it. */
function passFocus(from: Element): void {
  const row = from.closest('li');
  const next = row?.nextElementSibling ?? row?.previousElementSibling;
  next?.querySelector<HTMLElement>(`.${from.classList[0]}`)?.focus();
}

function TaskRow({ task, clock, dated, onEdit, ref }: Props) {
  const s = useWords();
  const { id, title, notes, dueDate, dueTime, priority, tags, repeat } = task;
  // A task that was just ticked off is already leaving this list; let the tick be seen before it goes.
  const present = useIsPresent();
  const [ticked, setTicked] = useState(false);
  const done = task.done || (ticked && !present);
  const target = { ids: [id], query: '' };
  const late = isOverdue(task, clock);
  const change = (action: Action, message: string) => act([action], message);
  const move = (day: string) => change({ type: 'update', ...target, set: { dueDate: day } }, s.say.updated(1, `${title}, ${dayText(day, clock.today, s)}`));
  const tomorrow = addDays(clock.today, 1);
  const forToday = dueDate === clock.today && !late;

  return (
    <m.li
      ref={ref}
      layout="position"
      className="row"
      data-done={done || undefined}
      data-priority={priority}
      data-late={late || undefined}
      initial={{ opacity: 0, height: 0, overflow: 'hidden' }}
      animate={{ opacity: 1, height: 'auto', transitionEnd: { overflow: 'visible' } }}
      exit={{ opacity: 0, height: 0, overflow: 'hidden', transition: { duration: 0.22, delay: ticked ? 0.45 : 0 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 40 }}
    >
      <div
        className="row-inner"
        draggable={!done}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, id);
          e.dataTransfer.effectAllowed = 'move';
        }}
      >
        <p className="row-when">
          {!dated && dueDate && <span>{dayShort(dueDate, clock.today, s)}</span>}
          {dueTime && <time dateTime={`${dueDate}T${dueTime}`}>{timeText(dueTime, s)}</time>}
        </p>
        <button
          type="button"
          role="checkbox"
          className="check"
          aria-checked={done}
          aria-label={done ? s.reopen(title) : s.complete(title)}
          onClick={(e) => {
            if (!e.detail) passFocus(e.currentTarget); // pressed with a key
            setTicked(!done);
            change({ type: done ? 'reopen' : 'complete', ...target }, done ? s.say.reopened(1, title) : s.say.completed(1, title));
          }}
        >
          <CheckIcon />
        </button>
        <button type="button" className="row-body" aria-haspopup="dialog" onClick={() => onEdit(task)}>
          <span className="row-title"><span>{title}</span></span>
          {(repeat || tags.length > 0 || notes || (priority !== 'normal' && !done)) && (
            <span className="row-meta">
              {priority === 'high' && !done && <span className="row-high">{s.high}</span>}
              {priority === 'low' && !done && <span>{s.low}</span>}
              {repeat && <span><RepeatIcon />{repeatText(repeat, s)}</span>}
              {tags.map((tag) => <span key={tag}>#{tag}</span>)}
              {notes && <span className="row-notes"><NoteIcon />{notes}</span>}
            </span>
          )}
        </button>
        <div className="row-tools">
          {!done && (
            <button type="button" className="tool" title={forToday || !dueDate || late ? s.toTomorrow : s.toToday} aria-label={forToday || !dueDate || late ? s.toTomorrow : s.toToday} onClick={() => move(forToday || !dueDate || late ? tomorrow : clock.today)}>
              {forToday || !dueDate || late ? <TomorrowIcon /> : <TodayIcon />}
            </button>
          )}
          <button type="button" className="tool" title={s.remove} aria-label={`${s.remove}: ${title}`} onClick={() => change({ type: 'delete', ...target }, s.say.deleted(1, title))}><TrashIcon /></button>
        </div>
      </div>
    </m.li>
  );
}

export default memo(TaskRow);
