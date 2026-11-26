/** What the Add title field holds: a name to search, a Wikidata id, or a link. */
export type AddInput = { kind: 'empty' } | { kind: 'name'; q: string } | { kind: 'qid'; qid: string } | { kind: 'url'; url: string; english: boolean };

const QID = /^(?:wd:)?q(\d{1,12})$/i;
const WIKIDATA_ITEM = /^https?:\/\/(?:www\.|m\.)?wikidata\.org\/(?:wiki|entity)\/(Q\d{1,12})\b/i;
const ENGLISH_WIKIPEDIA = /^https?:\/\/en(?:\.m)?\.wikipedia\.org\//i;

/** `Q42`, `q42` and `wd:Q42` are ids, as is a Wikidata item link; any other http(s) link is a URL; the rest is a name. */
export function classifyAddInput(raw: string): AddInput {
  const s = raw.trim();
  if (s === '') return { kind: 'empty' };
  const id = QID.exec(s) ?? WIKIDATA_ITEM.exec(s);
  if (id) return { kind: 'qid', qid: `Q${id[1]!.replace(/^Q/i, '')}` };
  if (/^https?:\/\//i.test(s)) return { kind: 'url', url: s, english: ENGLISH_WIKIPEDIA.test(s) };
  return { kind: 'name', q: s };
}

/** How the server records the way a title was found. */
export const inputSource = (input: AddInput): 'search' | 'qid' | 'wikipedia_url' => (input.kind === 'qid' ? 'qid' : input.kind === 'url' ? 'wikipedia_url' : 'search');
