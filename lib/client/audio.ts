// Microphone level, short sounds and the browser's own voice.

type AudioContextClass = typeof AudioContext;
const newContext = (): AudioContext | null => {
  const Context = window.AudioContext ?? (window as { webkitAudioContext?: AudioContextClass }).webkitAudioContext;
  return Context ? new Context() : null;
};

export interface Meter {
  /** Loudness right now, 0 to 1. */
  level: () => number;
  /** False while the browser keeps the meter asleep, as iPhones sometimes do: then a level of 0 says nothing. */
  works: () => boolean;
  close: () => void;
}

export function openMeter(stream: MediaStream): Meter | null {
  const ctx = newContext();
  if (!ctx) return null;
  void ctx.resume().catch(() => {});
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return {
    level: () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const x of samples) sum += x * x;
      return Math.min(1, Math.sqrt(sum / samples.length) * 7);
    },
    works: () => ctx.state === 'running',
    close: () => void ctx.close().catch(() => {}),
  };
}

let speaker: AudioContext | null = null;

/** Two soft notes, so that a person looking elsewhere knows the microphone is on. */
export function chime(): void {
  speaker ??= newContext();
  if (!speaker) return;
  void speaker.resume().catch(() => {});
  [523, 784].forEach((pitch, i) => {
    const at = speaker!.currentTime + i * 0.09;
    const tone = speaker!.createOscillator();
    const volume = speaker!.createGain();
    tone.type = 'sine';
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.07, at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    tone.connect(volume).connect(speaker!.destination);
    tone.start(at);
    tone.stop(at + 0.3);
  });
}

/** Enhanced system voices sound far better than the default ones, but have to be asked for. */
function bestVoice(lang: string): SpeechSynthesisVoice | undefined {
  const prefix = lang.slice(0, 2);
  const rank = (v: SpeechSynthesisVoice) => (/premium|natural|neural|enhanced/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 2 : 0) + (v.lang.replace('_', '-') === lang ? 1 : 0);
  return speechSynthesis.getVoices().filter((v) => v.lang.startsWith(prefix)).sort((a, b) => rank(b) - rank(a))[0];
}

/** Resolves when the text has been spoken, or was cut off. */
export function speak(text: string, lang: string): Promise<void> {
  if (!('speechSynthesis' in window) || !text) return Promise.resolve();
  speechSynthesis.cancel();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.05;
    const voice = bestVoice(lang);
    if (voice) utterance.voice = voice;
    utterance.onend = utterance.onerror = () => resolve();
    setTimeout(resolve, 3000 + text.length * 120); // some browsers never report the end
    speechSynthesis.speak(utterance);
  });
}

export const hush = (): void => {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
};
