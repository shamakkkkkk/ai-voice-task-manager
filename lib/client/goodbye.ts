// A conversation is over when a phrase has nothing in it but a goodbye: "No, that's all", "спасибо, всё".

const GOODBYE = /^\s*(?:(?:нет|всё|все|спасибо|это всё|хватит|стоп|пока|достаточно|ничего|больше ничего|no|nope|stop|thanks|thank you|that's (?:all|it)|bye|goodbye|nothing(?: else)?)[\s,.!]*)+$/i;
const JUST_NO = /^\s*(?:нет|no|nope)[\s.!]*$/i;
const ANYTHING_ELSE = /\b(?:else|more)\b|ещё|еще/i;

/** `asked` is what they were told before. A plain "no" can answer all sorts of questions, so it only counts after "anything else?". */
export const isGoodbye = (said: string, asked: string): boolean => GOODBYE.test(said) && (!JUST_NO.test(said) || ANYTHING_ELSE.test(asked));
