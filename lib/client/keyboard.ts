// Shortcuts for the whole page. Physical keys (`code`) are used, so they work in every keyboard layout.
import { keyDown, keyUp, stop, useRecorder } from './recorder.ts';
import { undo } from './store.ts';

const TYPING = 'input, textarea, select, dialog, [popover]';

export function watchKeys(): () => void {
  // A button that was clicked keeps the focus. Pressing the space bar afterwards is meant for the microphone, not for it.
  let clicked = false;
  let talking = false;

  const onPointer = () => {
    clicked = true;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Tab') clicked = false;
    const target = e.target as Element;
    if (target.closest(TYPING) || document.querySelector('dialog[open], :popover-open')) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === 'KeyZ') {
      e.preventDefault();
      return undo();
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Escape' && useRecorder.getState().phase !== 'idle') stop();
    if (e.code === 'KeyN') {
      e.preventDefault();
      document.getElementById('composer')?.focus();
    }
    if (e.code !== 'Space' || (target.closest('button, a') && !clicked && !target.closest('.mic'))) return;
    e.preventDefault();
    if (e.repeat) return;
    talking = true;
    keyDown();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || !talking) return;
    e.preventDefault(); // some browsers click the focused button now
    talking = false;
    keyUp();
  };
  /** Switching to another window while the key is down: its release will never arrive here. */
  const onBlur = () => {
    if (talking) keyUp();
    talking = false;
  };

  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
  };
}
