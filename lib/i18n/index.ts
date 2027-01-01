import type { Locale } from '../types.ts';
import { en, type Strings } from './en.ts';
import { ru } from './ru.ts';

export type { Strings };
export const STRINGS: Record<Locale, Strings> = { en, ru };
