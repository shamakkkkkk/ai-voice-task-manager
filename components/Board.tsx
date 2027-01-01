'use client';
import { AnimatePresence, LayoutGroup, m } from 'motion/react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Clock, Locale, Task } from '../lib/types.ts';
import { act, addExamples, useApp } from '../lib/client/store.ts';
import { localClock } from '../lib/dates.ts';
import { capital, dayText, headline } from '../lib/describe.ts';
import { exampleTasks } from '../lib/examples.ts';
import { doneTasks, groupOpen, openTasks, searchTasks, type Group } from '../lib/tasks/view.ts';
import { CheckIcon, ChevronIcon, CloseIcon, MicIcon, PlusIcon, SearchIcon } from './icons.tsx';
import Languages from './Languages.tsx';
import Menu from './Menu.tsx';
import TaskRow from './TaskRow.tsx';
import WeekStrip from './WeekStrip.tsx';
import { useWords } from './words.tsx';

function Skeleton() {
  return <div className="skeleton" aria-hidden="true">{[62, 44, 70, 38].map((width) => <i key={width} style={{ width: `${width}%` }} />)}</div>;
}

function Empty({ clock }: { clock: Clock | null }) {
  const s = useWords();
  return (
    <div className="empty">
      <h3>{s.emptyTitle}</h3>
      <p>{s.emptyText}</p>
      <button type="button" className="quiet" onClick={() => clock && addExamples(exampleTasks(s.intl.startsWith('ru') ? 'ru' : 'en', clock))}>{s.fillExamples}</button>
    </div>
  );
}

interface RowsProps {
  tasks: readonly Task[];
  clock: Clock;
  dated: boolean;
  onEdit: (task: Task) => void;
}

/** Rows of one group. */
function Rows({ tasks, clock, dated, onEdit }: RowsProps) {
  return <ul><AnimatePresence initial={false} propagate>{tasks.map((task) => <TaskRow key={task.id} task={task} clock={clock} dated={dated} onEdit={onEdit} />)}</AnimatePresence></ul>;
}

interface Props {
  clock: Clock | null;
  onEdit: (task: Task | 'new', day?: string | null) => void;
  onLocale: (locale: Locale) => void;
}

export default function Board({ clock, onEdit, onLocale }: Props) {
  const s = useWords();
  const { tasks, ready, online, waiting, server } = useApp();
  const [day, setDay] = useState<string | null>(null);
  const [query, setQuery] = useState<string | null>(null); // null: the search field is closed
  const [showDone, setShowDone] = useState<boolean | null>(null); // null: nobody has decided yet
  const search = useDeferredValue(query?.trim() ?? '');
  const field = useRef<HTMLInputElement>(null);

  // "/" opens the search from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== '/' && e.code !== 'Slash') || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest('input, textarea, dialog')) return;
      e.preventDefault();
      setQuery((q) => q ?? '');
      field.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const shown = useMemo(() => (search ? searchTasks(tasks, search) : tasks), [tasks, search]);

  const title = clock && headline(clock.today, s);
  const open = tasks.filter((t) => !t.done);
  const today = clock ? open.filter((t) => t.dueDate === clock.today).length : 0;
  const overdue = clock ? open.filter((t) => t.dueDate && t.dueDate < clock.today) : [];
  const doneToday = clock ? tasks.filter((t) => t.done && t.doneAt && localClock(new Date(t.doneAt)).today === clock.today).length : 0;
  const done = doneTasks(shown).filter((t) => !day || t.dueDate === day);
  const groups = clock ? (day ? [{ group: 'day' as const, tasks: openTasks(shown).filter((t) => t.dueDate === day) }].filter((g) => g.tasks.length) : groupOpen(shown, clock)) : [];
  const filtered = Boolean(day ?? search);
  const doneOpen = showDone ?? (Boolean(search) && !groups.length); // a search that finds nothing else shows what it did find
  const heading = (group: Group | 'day') => (group === 'day' ? capital(dayText(day!, clock!.today, s, 'long')) : s.groups[group]);

  return (
    <section className="board" aria-label={s.board}>
      <header className="board-top">
        <p className="brand board-brand" aria-hidden="true"><span className="logo"><MicIcon /></span>{s.title}</p>
        <div className="board-day">
          {/* The date is written into the static page before React gets here, see lib/client/early.ts. */}
          <h2 suppressHydrationWarning>{title ? `${title.weekday},` : '\u00a0'}<br />{title?.date ?? '\u00a0'}</h2>
          <p className="summary">{clock && ready ? s.summary(today, overdue.length, doneToday) : '\u00a0'}</p>
        </div>
        <div className="board-tools">
          <Languages onLocale={onLocale} short />
          <button type="button" className="round" aria-label={s.search} title={s.search} aria-expanded={query !== null} onClick={() => setQuery((q) => (q === null ? '' : null))}><SearchIcon /></button>
          <button type="button" className="round add" aria-label={s.add} title={s.add} onClick={() => onEdit('new', day)}><PlusIcon /><span>{s.add}</span></button>
          <Menu onLocale={onLocale} />
        </div>
      </header>

      {clock ? <WeekStrip tasks={tasks} clock={clock} day={day} onDay={setDay} /> : <div className="week" />}

      {query !== null && (
        <div className="search">
          <SearchIcon />
          <input
            id="search"
            ref={field}
            autoFocus
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery(null)}
            placeholder={s.search}
            aria-label={s.search}
            autoComplete="off"
          />
          <button type="button" className="tool" aria-label={s.clearSearch} onClick={() => setQuery(null)}><CloseIcon /></button>
        </div>
      )}
      {!online && <p className="note">{s.net.offline(waiting)}</p>}
      {server?.persistent === false && <p className="note">{s.net.temporary}</p>}

      {!clock || !ready ? (
        <div className="early"><Skeleton /><Empty clock={clock} /></div>
      ) : (
        <LayoutGroup>
          {/* The key makes a filter take effect at once: rows only slide when something happens to a task. */}
          <AnimatePresence key={[day, search].join()} initial={false}>
            {groups.map(({ group, tasks: rows }) => (
              <m.section key={group} className="group" data-group={group} exit={{ opacity: 0, height: 0, overflow: 'hidden', transition: { duration: 0.2, delay: 0.45 } }}>
                <header>
                  <h3>{heading(group)}<span>{rows.length}</span></h3>
                  {group === 'overdue' && !filtered && (
                    <button type="button" className="quiet" onClick={() => act([{ type: 'update', ids: rows.map((t) => t.id), query: '', set: { dueDate: clock.today } }], s.say.updated(rows.length, rows[0]!.title))}>{s.toToday}</button>
                  )}
                  {group === 'day' && <button type="button" className="quiet" onClick={() => setDay(null)}>{s.showAll}</button>}
                </header>
                <Rows tasks={rows} clock={clock} dated={group === 'today' || group === 'tomorrow' || group === 'day' || group === 'someday'} onEdit={onEdit} />
              </m.section>
            ))}
          </AnimatePresence>
          {!groups.length &&
            (day ? <p className="nothing"><b>{heading('day')}</b>{search && !done.length ? s.noMatches : s.emptyDay}<button type="button" className="quiet" onClick={() => setDay(null)}>{s.showAll}</button></p>
            : search ? !done.length && <p className="nothing">{s.noMatches}</p>
            : done.length > 0 ? <p className="nothing all-done"><CheckIcon />{s.allDone}</p>
            : <Empty clock={clock} />)}
          {done.length > 0 && (
            <section className="group" data-group="done">
              <header>
                <h3><button type="button" aria-expanded={doneOpen} onClick={() => setShowDone(!doneOpen)}>{s.doneTitle}<span>{done.length}</span><ChevronIcon /></button></h3>
                {doneOpen && !filtered && <button type="button" className="quiet" onClick={() => act([{ type: 'delete', ids: done.map((t) => t.id), query: '' }], s.say.deleted(done.length, done[0]!.title))}>{s.clearDone}</button>}
              </header>
              {doneOpen && <Rows tasks={done} clock={clock} dated onEdit={onEdit} />}
            </section>
          )}
        </LayoutGroup>
      )}
    </section>
  );
}
