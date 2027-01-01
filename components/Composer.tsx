'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Task } from '../lib/types.ts';
import { submit } from '../lib/client/recorder.ts';
import { LIMITS } from '../lib/limits.ts';
import { SendIcon } from './icons.tsx';
import Marked from './Marked.tsx';
import { useWords } from './words.tsx';

/** Text shared from another app arrives in the address, see app/manifest.ts. */
function takeShared(onText: (text: string) => void): void {
  const params = new URLSearchParams(location.search);
  const words = ['title', 'text', 'url'].map((name) => params.get(name)?.trim()).filter(Boolean);
  if (!words.length) return;
  history.replaceState(null, '', location.pathname);
  onText([...new Set(words)].join(' ').slice(0, LIMITS.phrase));
}

/** Type a task. What the app recognises lights up while you are still typing. */
export default function Composer({ busy, tasks }: { busy: boolean; tasks: readonly Task[] }) {
  const s = useWords();
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);

  useEffect(() => {
    takeShared((shared) => {
      setText(shared);
      field.current?.focus();
    });
  }, []);

  const send = async () => {
    const phrase = text;
    if (!phrase.trim() || busy) return;
    setText('');
    if (!(await submit(phrase))) setText((now) => now || phrase); // nothing typed is ever lost
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void send();
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="composer-field">
        <div className="composer-mirror" ref={mirror} aria-hidden="true">{text && <Marked text={text} tasks={tasks} />}</div>
        <textarea
          id="composer"
          ref={field}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={(e) => {
            if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
          }}
          placeholder={s.placeholder}
          aria-label={s.placeholder}
          maxLength={LIMITS.phrase}
          autoComplete="off"
          enterKeyHint="send"
        />
      </div>
      <button type="submit" className="round" aria-label={s.send} disabled={busy || !text.trim()}><SendIcon /></button>
    </form>
  );
}
