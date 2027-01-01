// A phrase that remembers which of its words have been understood.
//
// Recognised parts are blanked out in place instead of being cut, so every position still refers to what the person
// actually said. That is what lets the interface highlight "tomorrow at five" while the words are still arriving.

export type SpanKind = 'date' | 'time' | 'repeat' | 'priority' | 'tag' | 'command';

export interface Span {
  start: number;
  end: number;
  kind: SpanKind;
}

const BEFORE = '(?<![\\p{L}\\p{N}_])';
const AFTER = '(?![\\p{L}\\p{N}_])';

/**
 * The letters of both languages, accents included. A pattern with \p{L}, which means every script there is, takes a
 * browser three times as long to get ready, and with this many patterns a phone feels that on the first phrase.
 */
const LETTERS = 'A-Za-z\\u00c0-\\u024f\\u0400-\\u052f';

/** Lets patterns be written with plain spaces (" " is any whitespace, " ?" is an optional gap) and with \p{L}. */
const plain = (source: string): string =>
  source.replace(/ \?/g, '\\s*').replace(/ /g, '\\s+').replaceAll('[\\p{L}\\p{N}', `[${LETTERS}0-9`).replaceAll('\\p{L}', `[${LETTERS}]`);

/** A word-bounded pattern that understands Cyrillic (\b does not). */
export const words = (source: string): RegExp => new RegExp(plain(`${BEFORE}(?:${source})${AFTER}`), 'gu');

/** The same, anchored to the beginning of the phrase. Swallows the punctuation that follows. */
export const opening = (source: string): RegExp => new RegExp(plain(`^[\\s,.:;!?-]*(?:${source})${AFTER}[\\s,.:;!?-]*`), 'gu');

/** The same, anchored to the end. */
export const closing = (source: string): RegExp => new RegExp(plain(`[\\s,.:;!?-]*${BEFORE}(?:${source})[\\s,.:;!?-]*$`), 'gu');

const SAME_LENGTH: [RegExp, string][] = [
  [/ё/g, 'е'],
  [/[“”«»„]/g, '"'],
  [/[’‘`]/g, "'"],
  [/[–—−]/g, '-'],
  [/\u00a0/g, ' '],
  [/([ap])\.m\./g, '$1m  '],
  [/([ap])\.m(?![\p{L}])/gu, '$1m '],
];

/** Lower-cased copy with unified characters and exactly the same length, so positions are interchangeable. */
export function foldKeepingLength(raw: string): string {
  const lower = Array.from(raw, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');
  return SAME_LENGTH.reduce((s, [re, to]) => s.replace(re, to), lower);
}

const blank = (s: string, from: number, to: number) => s.slice(0, from) + ' '.repeat(to - from) + s.slice(to);

export class Phrase {
  /** Folded text, used for matching. Understood parts are spaces. */
  text: string;
  /** Original text with the same parts blanked out. */
  rest: string;
  readonly offset: number;
  readonly spans: Span[] = [];

  constructor(raw: string, offset = 0) {
    this.rest = raw;
    this.text = foldKeepingLength(raw);
    this.offset = offset;
  }

  /** Finds the first match that `value` accepts, remembers it as understood and returns the value. */
  read<T>(re: RegExp, kind: SpanKind | null, value: (m: RegExpExecArray) => T | null): T | null {
    for (const m of this.text.matchAll(re)) {
      const v = value(m);
      if (v === null) continue;
      this.forget(m.index, m.index + m[0].length, kind);
      return v;
    }
    return null;
  }

  has(re: RegExp): boolean {
    return this.text.search(re) >= 0;
  }

  /** Marks a range as understood. */
  forget(from: number, to: number, kind: SpanKind | null): void {
    if (kind) {
      // Patterns swallow the punctuation around the words; a highlighter would not.
      const start = from + this.rest.slice(from, to).search(/[^\s,.:;!?-]/);
      const end = from + this.rest.slice(from, to).replace(/[\s,.:;!?-]+$/, '').length;
      if (start >= from && end > start) this.spans.push({ start: start + this.offset, end: end + this.offset, kind });
    }
    this.text = blank(this.text, from, to);
    this.rest = blank(this.rest, from, to);
  }

  /** A part of this phrase that can be parsed on its own; positions still refer to the original. */
  slice(from: number, to: number): Phrase {
    return new Phrase(this.rest.slice(from, to), this.offset + from);
  }

  get isEmpty(): boolean {
    return !/[\p{L}\p{N}]/u.test(this.text);
  }
}
