import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SeedModifier } from '../engine/types.ts';
import { axisWords, eitherOf, genreLabel, joinWords, t } from '../i18n/index.ts';
import type { Understood } from '../server/recommend-core.ts';
import type { Removal } from '../server/request-parts.ts';

/** One chip: its text, the part of the request it takes back when it has a remove mark, and what a test picks it out by. */
interface Chip {
  text: string;
  part?: Removal;
  testId?: string;
  value?: string;
}

/** A left-out genre by its theme name when it has one (the never genres), else by its genre name ("Western"). */
const withoutLabel = (genre: string) => (t.themes as Partial<Record<string, { label: string }>>)[genre]?.label ?? genreLabel(genre);

/** What a modifier comes to: the year or the length it sets when the film has one, else how the picks differ from the film. */
function modifierText(m: SeedModifier, title: string, limits: Understood['seedLimits']): string {
  if (m === 'newer' && limits?.fromYear != null) return t.understood.fromYear(limits.fromYear);
  if (m === 'shorter' && limits?.maxRuntimeMin != null) return t.understood.runtime(limits.maxRuntimeMin);
  return t.understood.than[m](title);
}

/** `named`: the page says the mood or the film and the limits beside the chips, so they are left out. */
function understoodChips(u: Understood, named: boolean): Chip[] {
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
  if (u.maxRuntimeMin != null && !named) add(t.understood.runtime(u.maxRuntimeMin), { part: 'runtime', testId: 'understood-runtime' });
  // The company changes in the limits, so its chip has no remove mark.
  if (!named) add(t.company[u.company], { testId: 'understood-company' });
  if (u.includeDocumentaries) add(t.understood.documentaries, { part: 'documentaries', testId: 'understood-documentaries' });
  if (u.lesserKnown) add(t.understood.lesserKnown, { part: 'lesser_known', testId: 'understood-lesser-known' });
  // An answer with no picks by design matched nothing by meaning.
  if (u.semantic && !u.unclear && !u.series && !u.didYouMean) add(t.understood.semantic, { testId: 'understood-semantic' });
  if (u.suitability) add(t.understood.suitability[u.suitability], { testId: 'understood-suitability' });
  // The genres the text rules out can come back; the never genres of the profile cannot.
  const never = u.without?.filter((g) => !u.leftOut?.includes(g));
  for (const genre of u.leftOut ?? []) add(t.understood.without(withoutLabel(genre)), { part: `genre_out:${genre}`, testId: 'understood-left-out', value: genre });
  for (const c of u.conditions ?? []) if ('codes' in c) add(t.understood.origin[c.kind](eitherOf(c.names)), { part: c.id, testId: 'understood-origin', value: c.id });
  if (never?.length) add(t.understood.without(joinWords(never.map(withoutLabel))), { testId: 'understood-without' });
  if (u.ceiling) add(t.understood.ceiling[u.ceiling], { testId: 'understood-ceiling' });
  return chips;
}

/**
 * What the server took from the request, as chips above the cards. A chip with a remove mark takes
 * its part back (`onDrop`). Under them stand the words the catalogue knows nothing about, and each
 * phrase that was read and left out, with the reason. A request that is only a mood has none,
 * unless the profile changed what fits it. `children` are controls that stand first in the list;
 * they show before the answer too.
 */
export function UnderstoodChips({
  understood,
  named = false,
  onDrop,
  children,
}: {
  understood?: Understood;
  named?: boolean;
  onDrop(part: Removal): void;
  children?: ReactNode;
}) {
  const chips = understood ? understoodChips(understood, named) : [];
  if (chips.length === 0 && !children) return null;
  const { unknown = [], dropped = [] } = understood ?? {};
  return (
    <>
      <ul className="chips" aria-label={t.tonight.understood}>
        <li className="chips-label" aria-hidden="true">
          {t.tonight.understood}
        </li>
        {children}
        {chips.map(({ text, part, testId, value }) => (
          <li className={part ? undefined : 'chip'} key={testId ? `${testId}:${value ?? ''}` : text} data-testid={testId} data-value={value}>
            {part ? (
              <button type="button" className="chip-toggle" aria-label={t.understood.remove(text)} onClick={() => onDrop(part)}>
                {text}
                <X className="icon" aria-hidden="true" />
              </button>
            ) : (
              text
            )}
          </li>
        ))}
      </ul>
      {unknown.length + dropped.length > 0 && (
        <ul className="dropped-list">
          {unknown.length > 0 && (
            <li className="note" data-testid="understood-unknown">
              {t.understood.notUsed(unknown)}
            </li>
          )}
          {dropped.map((d) => (
            <li className="note" key={`${d.reason}:${d.phrase}`} data-testid="understood-dropped" data-reason={d.reason}>
              {t.understood.dropped[d.reason](d.phrase, d.with ?? '')}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
