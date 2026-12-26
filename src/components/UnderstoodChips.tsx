import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SeedModifier } from '../engine/types.ts';
import { axisWords, eitherOf, genreLabel, joinWords, t } from '../i18n/index.ts';
import type { Condition } from '../server/conditions.ts';
import type { Understood } from '../server/recommend-core.ts';
import type { RecommendBody } from '../server/recommend-service.ts';
import type { Removal } from '../server/request-parts.ts';
import { namesService } from '../server/service-words.ts';

/** One chip: its text, the part of the request it takes back when it has a remove mark, and what a test picks it out by. */
interface Chip {
  text: string;
  part?: Removal;
  testId?: string;
  value?: string;
}

/** A left-out genre by its theme name when it has one (the never genres), else by its genre name ("Western"). */
const withoutLabel = (genre: string) => (t.themes as Partial<Record<string, { label: string }>>)[genre]?.label ?? genreLabel(genre);

/** A name of several words stays on one line of its chip. */
const unbroken = (name: string) => name.replaceAll(' ', '\u00a0');

/** One chip for each country or language left out, and one for a list of wanted ones: any of them will do. */
function originChips({ id, kind, codes, names }: Extract<Condition, { codes: readonly string[] }>): Array<{ text: string; part: Removal }> {
  const text = t.understood.origin[kind];
  if (kind === 'country_in' || kind === 'language_in') return [{ text: text(eitherOf(names.map(unbroken))), part: id }];
  return codes.map((code, i) => ({ text: text(unbroken(names[i]!)), part: `${kind}:${code}` }));
}

/** What a modifier comes to: the year or the length it sets when the film has one, else how the picks differ from the film. */
function modifierText(m: SeedModifier, title: string, limits: Understood['seedLimits']): string {
  if (m === 'newer' && limits?.fromYear != null) return t.understood.fromYear(limits.fromYear);
  if (m === 'shorter' && limits?.maxRuntimeMin != null) return t.understood.runtime(limits.maxRuntimeMin);
  return t.understood.than[m](title);
}

/** The limits of the form, which hold beside the typed ones. */
type FormLimits = Pick<RecommendBody, 'maxRuntimeMin' | 'familiarity' | 'company'>;
interface Options {
  /** The page says the mood or the film, so it is left out. */
  named?: boolean;
  form?: Partial<FormLimits>;
}

function understoodChips(u: Understood, { named = false, form = {} }: Options): Chip[] {
  const chips: Chip[] = [];
  const add = (text: string, chip: Omit<Chip, 'text'> = {}) => chips.push({ text, ...chip });
  if (u.seed && !named) {
    add(t.understood.closeTo(u.seed.title), { part: 'seed', testId: 'understood-seed' });
    for (const m of u.seed.modifiers) add(modifierText(m, u.seed.title, u.seedLimits), { part: m, testId: 'understood-modifier', value: m });
  }
  if (u.person) add(u.person.role === 'director' ? t.understood.director(u.person.name) : t.understood.actor(u.person.name), { part: 'person', testId: 'understood-person' });
  if (u.moodId && !named) add(t.understood.mood(t.moods[u.moodId].label));
  if (u.axes) {
    const words = axisWords(u.axes);
    if (words) add(t.understood.axes(words), { part: 'axes', testId: 'understood-axes' });
  }
  if (u.genres?.length) add(t.understood.genres(joinWords(u.genres.map(genreLabel))), { part: 'genres', testId: 'understood-genres' });
  if (u.era) add(u.era.from === u.era.to ? t.understood.year(u.era.from) : t.understood.era(u.era.from), { part: 'era', testId: 'understood-era' });
  if (u.releasedSince) add(t.understood.recent, { part: 'released', testId: 'understood-released' });
  for (const word of u.applied ?? []) add(t.understood.applied[word], { part: word, testId: 'understood-applied', value: word });
  if (form.maxRuntimeMin != null) add(t.understood.runtime(form.maxRuntimeMin), { part: 'runtime', testId: 'understood-runtime', value: 'runtime' });
  for (const c of u.conditions ?? []) if (c.kind === 'minutes') add(t.understood.runtime(c.max), { part: c.id, testId: 'understood-runtime', value: c.id });
  // A typed With kids has no other control. The company of the form changes in the limits, so its chip leaves only beside the typed one or on a page short of films.
  if (u.typedKids) add(t.company.kids, { part: 'company', testId: 'understood-company', value: 'company' });
  const formKids = u.company === 'kids' && (u.limits?.includes('form_company') || (u.typedKids && form.company === 'kids'));
  if (formKids) add(t.company.kids, { part: 'form_company', testId: 'understood-company', value: 'form_company' });
  else if (!named && !u.typedKids) add(t.company[u.company], { testId: 'understood-company' });
  if (u.includeDocumentaries) add(t.understood.documentaries, { part: 'documentaries', testId: 'understood-documentaries' });
  if (form.familiarity) add(t.understood.lesserKnown, { part: 'familiarity', testId: 'understood-lesser-known', value: 'familiarity' });
  if (u.conditions?.some((c) => c.kind === 'less_known')) add(t.understood.lesserKnown, { part: 'lesser_known', testId: 'understood-lesser-known', value: 'lesser_known' });
  // An answer with no picks by design matched nothing by meaning.
  if (u.semantic && !u.unclear && !u.series && !u.didYouMean) add(t.understood.semantic, { testId: 'understood-semantic' });
  if (u.suitability) add(t.understood.suitability[u.suitability], { testId: 'understood-suitability' });
  // The genres the text rules out can come back; the never genres of the profile cannot.
  const never = u.without?.filter((g) => !u.leftOut?.includes(g));
  for (const genre of u.leftOut ?? []) add(t.understood.without(withoutLabel(genre)), { part: `genre_out:${genre}`, testId: 'understood-left-out', value: genre });
  // A country that the text names twice is one chip.
  const origins = new Map((u.conditions ?? []).flatMap((c) => ('codes' in c ? originChips(c) : [])).map((c) => [c.part, c.text]));
  for (const [part, text] of origins) add(text, { part, testId: 'understood-origin', value: part });
  if (never?.length) add(t.understood.without(joinWords(never.map(withoutLabel))), { testId: 'understood-without' });
  if (u.ceiling) add(t.understood.ceiling[u.ceiling], { testId: 'understood-ceiling' });
  return chips;
}

/**
 * What the server took from the request, as chips under the row of films. A chip with a remove mark
 * takes its part back (`onDrop`). A request that is only a mood has none, unless the form or the
 * profile limits what fits it. `children` are controls that stand first in the list;
 * they show before the answer too.
 */
export function UnderstoodChips({
  understood,
  onDrop,
  children,
  ...options
}: Options & {
  understood?: Understood;
  onDrop(part: Removal): void;
  children?: ReactNode;
}) {
  const chips = understood ? understoodChips(understood, options) : [];
  if (chips.length === 0 && !children) return null;
  return (
    <ul className="chips" aria-label={t.tonight.understood}>
      <li className="chips-label" aria-hidden="true">
        {t.tonight.understood}
      </li>
      {children}
      {chips.map(({ text, part, testId, value }) => (
        <li className={part ? undefined : 'chip'} key={testId ? `${testId}:${value ?? ''}` : text} data-testid={testId} data-value={value}>
          {part ? (
            <button type="button" className="chip-toggle" aria-label={t.understood.remove(text.replaceAll('\u00a0', ' '))} onClick={() => onDrop(part)}>
              {text}
              <X className="icon" aria-hidden="true" />
            </button>
          ) : (
            text
          )}
        </li>
      ))}
    </ul>
  );
}

/** True when some words of the request set nothing. */
export const notUsed = (u?: Understood) => Boolean(u?.unknown?.length || u?.dropped?.length);

/** The words of the request that set nothing: those the catalogue knows nothing about, then each phrase that was read and left out, with the reason. `watch`: the picks can say where to watch them. */
export function NotUsed({ understood, watch = false }: { understood?: Understood; watch?: boolean }) {
  const { unknown = [], dropped = [] } = understood ?? {};
  if (!notUsed(understood)) return null;
  const services = watch ? unknown.filter(namesService) : [];
  const rest = unknown.filter((words) => !services.includes(words));
  return (
    <ul className="dropped-list">
      {rest.length > 0 && (
        <li className="note" data-testid="understood-unknown">
          {t.understood.notUsed(rest)}
        </li>
      )}
      {services.length > 0 && (
        <li className="note" data-testid="understood-service">
          {t.understood.service(services)}
        </li>
      )}
      {dropped.map((d) => (
        <li className="note" key={`${d.reason}:${d.phrase}`} data-testid="understood-dropped" data-reason={d.reason}>
          {t.understood.dropped[d.reason](d.phrase, d.with ?? '')}
        </li>
      ))}
    </ul>
  );
}
