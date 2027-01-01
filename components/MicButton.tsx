'use client';
import { useEffect, useRef } from 'react';
import { loudness, type Phase } from '../lib/client/recorder.ts';
import { HangUpIcon, MicIcon, StopIcon } from './icons.tsx';

interface Props {
  phase: Phase;
  talking: boolean;
  label: string;
  onPress: () => void;
}

/** The one big button. While somebody speaks, a ring around it grows and shrinks with the voice. */
export default function MicButton({ phase, talking, label, onPress }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const sounding = phase === 'listening' || phase === 'speaking';

  useEffect(() => {
    const el = button.current;
    if (!el || !sounding || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let level = 0;
    const loop = () => {
      const wanted = loudness();
      level += (wanted - level) * (wanted > level ? 0.45 : 0.12);
      el.style.setProperty('--level', level.toFixed(3));
      frame = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(frame);
      el.style.removeProperty('--level');
    };
  }, [sounding]);

  return (
    <button ref={button} type="button" className="mic" onClick={onPress} aria-label={label} disabled={phase === 'thinking' && !talking}>
      {phase === 'idle' ? <MicIcon /> : talking ? <HangUpIcon /> : phase === 'listening' ? <StopIcon /> : <MicIcon />}
    </button>
  );
}
