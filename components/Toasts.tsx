'use client';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useState } from 'react';
import { dismiss, undo, useApp } from '../lib/client/store.ts';
import { CloseIcon } from './icons.tsx';
import { useWords } from './words.tsx';

/** One short message at a time, with an undo where there is something to take back. */
export default function Toasts() {
  const s = useWords();
  const toast = useApp((state) => state.toast);
  const [held, setHeld] = useState(false); // nobody should have to race the timer

  useEffect(() => {
    if (!toast || held) return;
    const timer = setTimeout(dismiss, toast.problem ? 10_000 : 6000);
    return () => clearTimeout(timer);
  }, [toast, held]);

  return (
    <div className="toasts" aria-live="polite" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <AnimatePresence mode="popLayout">
        {toast && (
          <m.div key={toast.id} className="toast" role={toast.problem ? 'alert' : undefined} data-problem={toast.problem || undefined} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ type: 'spring', stiffness: 480, damping: 36 }}>
            <p>{toast.text}</p>
            {toast.undo && <button type="button" onClick={() => undo(toast.undo!)}>{s.undo}</button>}
            <button type="button" className="tool" aria-label={s.close} onClick={dismiss}><CloseIcon /></button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
