import { axisWords, genreLabel, joinWords, t } from '../i18n/index.ts';
import type { Understood } from '../server/recommend-service.ts';

function understoodChips(u: Understood): string[] {
  const chips: string[] = [];
  if (u.seed) chips.push(t.understood.like(u.seed.title));
  if (u.seed?.modifiers.length) chips.push(joinWords(u.seed.modifiers.map((m) => t.modifiers[m]!)));
  if (u.moodId) chips.push(t.understood.mood(t.moods[u.moodId].label));
  if (u.axes) {
    const words = axisWords(u.axes, 4);
    if (words) chips.push(t.understood.axes(words));
  }
  if (u.genres?.length) chips.push(t.understood.genres(joinWords(u.genres.map(genreLabel))));
  if (u.maxRuntimeMin != null) chips.push(t.understood.runtime(u.maxRuntimeMin));
  chips.push(t.company[u.company]);
  if (u.includeDocumentaries) chips.push(t.understood.documentaries);
  if (u.lesserKnown) chips.push(t.understood.lesserKnown);
  return chips;
}

/** What the server took from the request, as chips above the cards. */
export function UnderstoodChips({ understood }: { understood: Understood }) {
  return (
    <ul className="chips" aria-label={t.tonight.understood}>
      <li className="chips-label" aria-hidden="true">
        {t.tonight.understood}
      </li>
      {understoodChips(understood).map((c) => (
        <li className="chip" key={c}>
          {c}
        </li>
      ))}
      {understood.suitability && (
        <li className="chip" data-testid="understood-suitability">
          {t.understood.suitability[understood.suitability]}
        </li>
      )}
      {understood.without && (
        <li className="chip" data-testid="understood-without">
          {t.understood.without(joinWords(understood.without.map((g) => t.themes[g].label)))}
        </li>
      )}
      {understood.ceiling && (
        <li className="chip" data-testid="understood-ceiling">
          {t.understood.ceiling[understood.ceiling]}
        </li>
      )}
    </ul>
  );
}
