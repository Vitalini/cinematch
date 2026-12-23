import type { ReactNode } from 'react';
import { axisWords, genreLabel, joinWords, t } from '../i18n/index.ts';
import type { Understood } from '../server/recommend-service.ts';

/** One chip: its text, and for the parts a test or a reader picks out, a test id and a value. */
interface Chip {
  text: string;
  testId?: string;
  value?: string;
}

/** A left-out genre by its theme name when it has one (the never genres), else by its genre name ("Western"). */
const withoutLabel = (genre: string) => (t.themes as Partial<Record<string, { label: string }>>)[genre]?.label ?? genreLabel(genre);

/** `named`: the page says the mood or the film and the limits beside the chips, so they are left out. */
function understoodChips(u: Understood, named: boolean): Chip[] {
  const chips: Chip[] = [];
  const add = (text: string, testId?: string, value?: string) => chips.push({ text, testId, value });
  if (u.seed && !named) add(t.understood.like(u.seed.title, u.seed.year));
  if (u.seed?.modifiers.length && !named) add(joinWords(u.seed.modifiers.map((m) => t.modifiers[m]!)));
  if (u.person) add(u.person.role === 'director' ? t.understood.director(u.person.name) : t.understood.actor(u.person.name), 'understood-person');
  if (u.moodId && !named) add(t.understood.mood(t.moods[u.moodId].label));
  if (u.axes) {
    const words = axisWords(u.axes);
    if (words) add(t.understood.axes(words));
  }
  if (u.genres?.length) add(t.understood.genres(joinWords(u.genres.map(genreLabel))));
  if (u.era) add(u.era.from === u.era.to ? t.understood.year(u.era.from) : t.understood.era(u.era.from), 'understood-era');
  if (u.releasedSince) add(t.understood.releasedSince(u.releasedSince), 'understood-released');
  for (const word of u.applied ?? []) add(t.understood.applied[word], 'understood-applied', word);
  if (u.maxRuntimeMin != null && !named) add(t.understood.runtime(u.maxRuntimeMin));
  if (!named) add(t.company[u.company]);
  if (u.includeDocumentaries) add(t.understood.documentaries);
  if (u.lesserKnown) add(t.understood.lesserKnown);
  // An answer with no picks by design matched nothing by meaning.
  if (u.semantic && !u.unclear && !u.series && !u.didYouMean) add(t.understood.semantic, 'understood-semantic');
  if (u.suitability) add(t.understood.suitability[u.suitability], 'understood-suitability');
  if (u.without) add(t.understood.without(joinWords(u.without.map(withoutLabel))), 'understood-without');
  if (u.ceiling) add(t.understood.ceiling[u.ceiling], 'understood-ceiling');
  return chips;
}

/**
 * What the server took from the request, as chips above the cards, and under them each phrase it
 * read and left out, with the reason. A request that is only a mood has none, unless the profile
 * changed what fits it. `children` are controls that stand first in the list; they show before the
 * answer too.
 */
export function UnderstoodChips({ understood, named = false, children }: { understood?: Understood; named?: boolean; children?: ReactNode }) {
  const chips = understood ? understoodChips(understood, named) : [];
  if (chips.length === 0 && !children) return null;
  return (
    <>
      <ul className="chips" aria-label={t.tonight.understood}>
        <li className="chips-label" aria-hidden="true">
          {t.tonight.understood}
        </li>
        {children}
        {chips.map((c) => (
          <li className="chip" key={c.text} data-testid={c.testId} data-value={c.value}>
            {c.text}
          </li>
        ))}
      </ul>
      {understood?.dropped?.length ? (
        <ul className="dropped-list">
          {understood.dropped.map((d) => (
            <li className="note" key={`${d.reason}:${d.phrase}`} data-testid="understood-dropped" data-reason={d.reason}>
              {t.understood.dropped[d.reason](d.phrase, d.with ?? '')}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
