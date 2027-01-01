'use client';
import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { Clock } from '../lib/types.ts';
import { usePrefs } from '../lib/client/prefs.ts';
import { perform, press, setMode, stop, useRecorder, type Phase } from '../lib/client/recorder.ts';
import { clearOutcome, useApp } from '../lib/client/store.ts';
import type { Strings } from '../lib/i18n/index.ts';
import Composer from './Composer.tsx';
import { CloseIcon, MicIcon } from './icons.tsx';
import Marked from './Marked.tsx';
import MicButton from './MicButton.tsx';
import Receipt from './Receipt.tsx';
import { useWords } from './words.tsx';

const MODES = ['phrase', 'talk'] as const;

function statusText(phase: Phase, talking: boolean, s: Strings): string {
  if (phase === 'idle') return talking ? s.status.idleTalk : s.status.idle;
  if (phase === 'listening' && talking) return s.status.ready;
  return s.status[phase];
}

/** Suggests something to say, a new idea every few seconds; it holds still while somebody is about to try it. */
function Example({ onTry }: { onTry: (text: string) => void }) {
  const s = useWords();
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setI((n) => n + 1), 6000);
    return () => clearInterval(timer);
  }, [held]);
  const text = s.examples[i % s.examples.length]!;
  return (
    <button
      type="button"
      className="example"
      onClick={() => onTry(text)}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span>{s.forExample}</span>
      <span className="said" key={text}><Marked text={text} /></span>
    </button>
  );
}

/**
 * The recorder. On a wide screen it stands next to the list; on a phone it is a bar at the bottom that opens up
 * while somebody is talking.
 */
export default function Recorder({ clock }: { clock: Clock | null }) {
  const s = useWords();
  const { phase, heard, reply, problem } = useRecorder();
  const tasks = useApp((state) => state.tasks);
  const outcome = useApp((state) => state.outcome);
  const server = useApp((state) => state.server);
  const talking = usePrefs((state) => state.mode === 'talk');
  const [open, setOpen] = useState(false);

  const active = phase !== 'idle';
  // Close again once the answer is there; the result stays visible on top of the bar.
  useEffect(() => {
    if (!open || active || problem || talking || !outcome) return;
    const timer = setTimeout(() => setOpen(false), 1200);
    return () => clearTimeout(timer);
  }, [open, active, problem, talking, outcome]);
  useEffect(() => {
    if (!outcome || open || !matchMedia('(max-width: 899px)').matches) return;
    const timer = setTimeout(clearOutcome, 12_000);
    return () => clearTimeout(timer);
  }, [outcome, open]);

  const onMic = () => {
    setOpen(true);
    press();
  };
  const hint = phase === 'idle' ? (talking ? s.pressSpace : s.holdSpace) : talking ? s.hangUp : phase === 'listening' ? s.finish : '';
  // Words stay for as long as they have something to do with what is going on; then the examples come back.
  const current = active || Boolean(outcome ?? problem);
  const said = (current && heard) || (phase === 'listening' && !reply ? s.goAhead : '');

  return (
    <section className="device" data-phase={phase} data-ai={server?.ai || undefined} data-open={open || undefined} aria-label={s.recorder}>
      <header className="device-top">
        <h1 className="brand"><span className="logo"><MicIcon /></span>{s.title}</h1>
        <button type="button" className="round device-close" aria-label={s.close} onClick={() => { stop(); setOpen(false); }}><CloseIcon /></button>
      </header>

      <div className="stage">
        <MicButton phase={phase} talking={talking} label={!active ? statusText(phase, talking, s) : talking ? s.hangUp : phase === 'listening' ? s.finish : s.stop} onPress={onMic} />
      </div>

      <div className="display">
        <p className="status" aria-live="polite">
          {statusText(phase, talking, s)}
          {hint && <span className={phase === 'idle' ? 'status-key' : undefined}>{hint}</span>}
        </p>
        {said ? (
          <p className="said" data-long={said.length > 90 || undefined} data-waiting={!heard || undefined}><span>{heard ? <Marked text={heard} tasks={tasks} /> : said}</span></p>
        ) : (
          !current && !talking && <Example onTry={(text) => void perform(text)} />
        )}
        {current && reply && <p className="reply">{reply}</p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>

      <div>
        <AnimatePresence mode="wait">
          {outcome && clock && (
            <m.div key={outcome.id} className="result" initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
              <Receipt outcome={outcome} clock={clock} />
            </m.div>
          )}
        </AnimatePresence>
      </div>

      <div className="controls">
        <div className="segments" role="group" aria-label={s.mode}>
          {MODES.map((mode) => (
            <button key={mode} type="button" aria-pressed={(mode === 'talk') === talking} onClick={() => setMode(mode)}>{s.modes[mode]}</button>
          ))}
        </div>
        <Composer busy={phase === 'thinking'} tasks={tasks} />
        <button type="button" className="mic mic-small" onClick={onMic} aria-label={statusText('idle', talking, s)}><MicIcon /></button>
      </div>
    </section>
  );
}
