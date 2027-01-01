'use client';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { PRIORITIES, type Clock, type Draft, type Task } from '../lib/types.ts';
import { act } from '../lib/client/store.ts';
import { addDays, dayOfWeek } from '../lib/dates.ts';
import { capital } from '../lib/describe.ts';
import { LIMITS } from '../lib/limits.ts';
import { formatRule, parseRule, type Rule } from '../lib/tasks/repeat.ts';
import { splitTags } from '../lib/tasks/tags.ts';
import { ChevronIcon, CloseIcon, TrashIcon } from './icons.tsx';
import { useWords } from './words.tsx';

const BLANK: Draft = { title: '', notes: '', dueDate: null, dueTime: null, priority: 'normal', tags: [], repeat: null };
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const FREQS = [['DAILY', 'daily'], ['WEEKLY', 'weekly'], ['MONTHLY', 'monthly'], ['YEARLY', 'yearly']] as const;

/** The fields that differ, so that saving never overwrites what another tab has changed meanwhile. */
function difference(before: Draft, after: Draft): Partial<Draft> {
  const changed = (Object.keys(BLANK) as (keyof Draft)[]).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  return Object.fromEntries(changed.map((key) => [key, after[key]]));
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}</div>;
}

interface Props {
  task: Task | 'new';
  /** Where a new task starts out: the day that is being looked at. */
  day: string | null;
  clock: Clock;
  onClose: () => void;
}

/** Everything about one task in a dialog; on a phone it comes up from the bottom. */
export default function Editor({ task, day, clock, onClose }: Props) {
  const s = useWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const pressedOutside = useRef(false); // not merely released there, as when selecting text
  const [before] = useState<Draft>(() => (task === 'new' ? { ...BLANK, dueDate: day } : task));
  const [draft, setDraft] = useState<Draft>(before);
  const [extras] = useState(Boolean(before.repeat ?? (before.notes || before.tags.length)));
  const [tagText, setTagText] = useState(before.tags.join(' '));
  const change = (fields: Partial<Draft>) => setDraft((d) => ({ ...d, ...fields }));
  const { title, notes, dueDate, dueTime, priority, repeat } = draft;
  const rule = parseRule(repeat);
  const setRule = (next: Rule | null) => change({ repeat: next && formatRule(next), ...(next && !dueDate && { dueDate: clock.today }) });

  const tags = splitTags(tagText);

  useEffect(() => {
    dialog.current?.showModal();
    // An existing task is usually opened to look at it: do not cover half of the phone with a keyboard.
    (task === 'new' ? titleField : dialog).current?.focus();
  }, [task]);

  const close = () => dialog.current?.close();
  const result = (): Draft => ({ ...draft, title: title.trim().replace(/\s+/g, ' '), notes: notes.trim(), tags });
  const changed = Object.keys(difference(before, result())).length > 0;

  const save = () => {
    const next = result();
    if (!next.title) return titleField.current?.focus();
    if (task === 'new') act([{ type: 'add', ...next }], s.say.added(1, next.title));
    else if (changed) act([{ type: 'update', ids: [task.id], query: '', set: difference(before, next) }], s.say.updated(1, next.title));
    close();
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save();
  };

  const days = rule?.days.length ? rule.days : dueDate ? [dayOfWeek(dueDate)] : [];
  const toggleDay = (one: number) => rule && setRule({ ...rule, days: days.includes(one) ? days.filter((d) => d !== one) : [...days, one] });
  const quick = [
    [s.editor.quick.today, clock.today],
    [s.editor.quick.tomorrow, addDays(clock.today, 1)],
  ] as const;

  return (
    <dialog
      ref={dialog}
      className="editor"
      tabIndex={-1}
      aria-labelledby="editor-title"
      onClose={() => setTimeout(onClose, 250)} // lets it slide away first
      onPointerDown={(e) => {
        pressedOutside.current = e.target === dialog.current;
      }}
      onClick={() => pressedOutside.current && !changed && close()}
      onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && save()}
    >
      <form onSubmit={onSubmit}>
        <header>
          <h2 id="editor-title">{task === 'new' ? s.editor.newTask : s.editor.task}</h2>
          <button type="button" className="round" aria-label={s.close} onClick={close}><CloseIcon /></button>
        </header>

        <div className="editor-body">
          <div className="grow" data-text={title}>
            <textarea
              ref={titleField}
              rows={1}
              value={title}
              onChange={(e) => change({ title: e.target.value.replace(/\n/g, ' ') })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                save();
              }}
              placeholder={s.editor.title}
              aria-label={s.editor.title}
              maxLength={LIMITS.title}
              required
            />
          </div>

          <div className="chips" role="group" aria-label={s.editor.date}>
            {quick.map(([label, date]) => <button key={label} type="button" className="chip" aria-pressed={dueDate === date} onClick={() => change({ dueDate: date })}>{label}</button>)}
            <button type="button" className="chip" aria-pressed={!dueDate} onClick={() => change({ dueDate: null, dueTime: null, repeat: null })}>{s.editor.noDate}</button>
          </div>
          <div className="fields">
            <Field label={s.editor.date}>{(id) => <input id={id} type="date" value={dueDate ?? ''} onChange={(e) => change(e.target.value ? { dueDate: e.target.value } : { dueDate: null, dueTime: null, repeat: null })} />}</Field>
            <Field label={s.editor.time}>{(id) => <input id={id} type="time" value={dueTime ?? ''} onChange={(e) => change({ dueTime: e.target.value || null, ...(e.target.value && !dueDate && { dueDate: clock.today }) })} />}</Field>
          </div>

          <fieldset className="field">
            <legend>{s.editor.priority}</legend>
            <div className="segments">
              {PRIORITIES.map((value) => (
                <label key={value} data-priority={value}>
                  <input type="radio" name="priority" value={value} checked={priority === value} onChange={() => change({ priority: value })} />
                  {s.editor.priorities[value]}
                </label>
              ))}
            </div>
          </fieldset>

          <details className="more" open={extras}>
            <summary>{s.editor.more}<ChevronIcon /></summary>
            <div className="more-body">
              <Field label={s.editor.repeat}>
                {(id) => (
                  <select id={id} value={rule?.freq ?? ''} onChange={(e) => setRule(e.target.value ? { freq: e.target.value as Rule['freq'], interval: 1, days: [] } : null)}>
                    <option value="">{s.editor.repeatOptions.never}</option>
                    {/* A phrase can ask for "every other week"; such a rule is shown and kept as it is. */}
                    {FREQS.map(([freq, name]) => <option key={freq} value={freq}>{rule?.freq === freq && rule.interval > 1 ? capital(s.repeats({ ...rule, days: [] })) : s.editor.repeatOptions[name]}</option>)}
                  </select>
                )}
              </Field>
              {rule?.freq === 'WEEKLY' && (
                <div className="weekdays" role="group" aria-label={s.editor.onDays}>
                  {WEEK.map((one, i) => <button key={one} type="button" aria-pressed={days.includes(one)} onClick={() => toggleDay(one)}>{s.weekStart[i]}</button>)}
                </div>
              )}
              <Field label={s.editor.tags}>
                {(id) => <input id={id} value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder={s.editor.tagsHint} autoComplete="off" autoCapitalize="none" />}
              </Field>
              <Field label={s.editor.notes}>{(id) => <textarea id={id} rows={3} value={notes} maxLength={LIMITS.notes} onChange={(e) => change({ notes: e.target.value })} />}</Field>
            </div>
          </details>
        </div>

        <footer>
          {task !== 'new' && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                act([{ type: 'delete', ids: [task.id], query: '' }], s.say.deleted(1, task.title));
                close();
              }}
            >
              <TrashIcon />{s.remove}
            </button>
          )}
          <button type="submit" className="primary">{s.editor.save}</button>
        </footer>
      </form>
    </dialog>
  );
}
