import { genreLabel, joinWords, t } from '../i18n/index.ts';
import type { Understood } from '../server/recommend-core.ts';
import type { Removal } from '../server/request-parts.ts';
import { LinkRow } from './LinkRow.tsx';

/** What the request becomes without the limit: "Any year", "Without kids". */
function rowName(part: Removal, u: Understood): string {
  const copy = t.nothingFits;
  const condition = u.conditions?.find((c) => c.id === part);
  // While another limit of the same kind holds, the row names only the one it takes away.
  const beside = (...kinds: string[]) => u.limits!.some((l) => l !== part && kinds.some((k) => l.startsWith(k)));
  if (condition?.kind === 'minutes') return beside('runtime', 'minutes:') ? copy.minutes(condition.max) : copy.runtime;
  if (condition?.kind === 'genre_out' && part !== 'not_scary') return copy.without(genreLabel(condition.genre));
  if (condition?.kind === 'country_in' || condition?.kind === 'language_in') return copy.origin[condition.kind];
  if (condition && 'codes' in condition) return copy.without(joinWords(condition.names));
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
      return beside('minutes:') ? copy.formMinutes : copy.runtime;
    case 'company':
      return beside('form_company') ? copy.typedCompany : copy.company;
    case 'form_company':
      return beside('company') ? copy.formCompany : copy.company;
    case 'lesser_known':
      return beside('familiarity') ? copy.typedLesserKnown : copy.lesserKnown;
    case 'familiarity':
      return beside('lesser_known') ? copy.formLesserKnown : copy.lesserKnown;
    default:
      return copy.years;
  }
}

/** Every limit of the request as a row. A tap on a row (`onDrop`) asks again without it; no limit leaves by itself. */
export function LimitRows({ understood, onDrop }: { understood: Understood; onDrop?(part: Removal): void }) {
  if (!understood.limits) return null;
  return (
    <ul className="link-rows">
      {understood.limits.map((part) => (
        <LinkRow key={part} testId={`without-${part}`} name={rowName(part, understood)} onPress={() => onDrop?.(part)} />
      ))}
    </ul>
  );
}

/** The answer when no film fits, or when the facts behind a condition are not there yet. */
export function NothingFits({ understood, onDrop }: { understood: Understood; onDrop?(part: Removal): void }) {
  const { limits, notReady } = understood;
  return (
    <div className="nothing-fits" data-testid="empty">
      <h3 className="state-title">{notReady ? t.nothingFits.notReady : t.nothingFits.title(limits?.length ?? 0)}</h3>
      <p className="note">{limits ? t.nothingFits.lead : t.nothingFits.other}</p>
      <LimitRows understood={understood} onDrop={onDrop} />
    </div>
  );
}
