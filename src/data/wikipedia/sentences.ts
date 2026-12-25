const ABBREVIATION = /(?:^|\s)(?:[A-Z]|Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No|U\.S|U\.K)\.$/;

/** The sentences of a cleaned article lead, in order. */
export function sentencesOf(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]["”')]?\s+(?=[A-Z0-9"“'(])/g)) {
    const end = m.index + m[0].trimEnd().length;
    if (ABBREVIATION.test(text.slice(start, end))) continue;
    sentences.push(text.slice(start, end).trim());
    start = m.index + m[0].length;
  }
  return [...sentences, text.slice(start).trim()];
}

/** The first whole sentences that fit in `max` characters; a longer first sentence is cut after a word. */
export function shortened(text: string, max: number): string {
  let out = '';
  for (const s of sentencesOf(text)) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > max) break;
    out = next;
  }
  return out || `${text.slice(0, max).replace(/[\s,;:]+\S*$/, '')}…`;
}
