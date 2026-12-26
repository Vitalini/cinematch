import { withoutSubject } from './text-words.ts';

/** The words that ask for a film with the kids. Apart from the parser, so that client code can read them without server code. */
export const KIDS_RE = /\b(?:with (?:the |my |our )?(?:kids|children)|for (?:the )?kids|kid-friendly|family[- ]friendly|(?<!\bcrime )family(?! saga)(?: night| film| movie)?)\b/i;
/** Kids words that ask for children also in the words after "about": a film about a dog for the kids. */
const WITH_KIDS_RE = /\b(?:with (?:the |my |our )(?:kids|children)|for (?:the )?kids|kid-friendly|family[- ]friendly)\b/i;

/** The words of a text that ask for a film with the kids, or null. "About a family of painters" is a subject. */
export const kidsPhrase = (text: string): RegExpMatchArray | null => withoutSubject(text).match(KIDS_RE) ?? text.match(WITH_KIDS_RE);
