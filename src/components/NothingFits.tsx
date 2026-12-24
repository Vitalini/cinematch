import { genreLabel, joinWords, t } from '../i18n/index.ts';
import type { Understood } from '../server/recommend-service.ts';
import type { RequestPart } from '../server/request-parts.ts';
import { LinkRow } from './LinkRow.tsx';

/** The server stops a count here (`limit-counts.ts`). */
const COUNT_LIMIT = 100;

/** What the request becomes without the limit: "Any year", "Without kids". */
function rowName(part: RequestPart, u: Understood): string {
  const copy = t.nothingFits;
  switch (part) {
    case 'lighter':
    case 'darker':
    case 'shorter':
    case 'faster':
    case 'newer':
      return copy.modifiers[part](u.seed?.title ?? '');
    case 'slow':
    case 'fast':
    case 'not_dark':
    case 'not_scary':
      return copy.applied[part];
    case 'person':
      return u.person?.role === 'actor' ? copy.actor : copy.director;
    case 'genres':
      return copy.genres;
    case 'runtime':
      return copy.runtime;
    case 'company':
      return copy.company;
    case 'without':
      return copy.without(joinWords((u.leftOut ?? []).map(genreLabel)));
    default:
      return copy.years;
  }
}

/**
 * The answer when no film fits: a row for each limit, with the films that fit once it alone is
 * taken away. A tap on a row (`onDrop`) asks again without it; no limit leaves by itself.
 */
export function NothingFits({ understood, onDrop }: { understood: Understood; onDrop?(part: RequestPart): void }) {
  const limits = understood.blocking ?? [];
  return (
    <div className="nothing-fits" data-testid="empty">
      <h3 className="state-title">{t.nothingFits.title(limits.length)}</h3>
      <p className="note">{limits.length ? t.nothingFits.lead : t.nothingFits.other}</p>
      {limits.length > 0 && (
        <ul className="link-rows">
          {limits.map(({ part, films }) => (
            <LinkRow key={part} testId={`without-${part}`} name={rowName(part, understood)} value={films == null ? undefined : t.nothingFits.films(films, COUNT_LIMIT)} onPress={() => onDrop?.(part)} />
          ))}
        </ul>
      )}
    </div>
  );
}
