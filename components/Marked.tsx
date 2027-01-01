'use client';
import { useMemo } from 'react';
import type { Task } from '../lib/types.ts';
import { localClock } from '../lib/dates.ts';
import { parsePhrase, type Span } from '../lib/nlu/local/index.ts';

/** The prerendered page and the first render in the browser have to agree, so examples use a fixed moment. */
const FIXED = { today: '2026-01-05', now: '10:00' };
const NO_TASKS: Task[] = [];

const WHEN = /^(?:date|time|repeat)$/;

/**
 * What is worth marking: the facts a task gets, in reading order and without overlaps. "Tomorrow at 5" is one mark, and
 * a comma right behind a marked word is marked too, or it could not be seen.
 */
function tidy(spans: readonly Span[], text: string): Span[] {
  const out: Span[] = [];
  for (const span of spans) {
    const last = out.at(-1);
    if (span.kind === 'command' || span.start < (last?.end ?? 0)) continue;
    if (last && WHEN.test(last.kind) && WHEN.test(span.kind) && !text.slice(last.end, span.start).trim()) last.end = span.end;
    else out.push({ ...span });
  }
  return out.map((span) => ({ ...span, end: /[,.:;!?]/.test(text.charAt(span.end)) ? span.end + 1 : span.end }));
}

/** A phrase in which the date, the time and everything else that was picked up is marked, as with a highlighter. */
export default function Marked({ text, tasks }: { text: string; tasks?: readonly Task[] }) {
  const parts = useMemo(() => {
    const spans = tidy(parsePhrase(text, { ...(tasks ? localClock() : FIXED), tasks: tasks ?? NO_TASKS }).spans, text);
    const out: { text: string; kind?: Span['kind'] }[] = [];
    let at = 0;
    for (const { start, end, kind } of spans) {
      if (start > at) out.push({ text: text.slice(at, start) });
      out.push({ text: text.slice(start, end), kind });
      at = end;
    }
    out.push({ text: text.slice(at) });
    return out;
  }, [text, tasks]);

  return parts.map((part, i) => (part.kind ? <mark key={i} data-kind={part.kind}>{part.text}</mark> : <span key={i}>{part.text}</span>));
}
