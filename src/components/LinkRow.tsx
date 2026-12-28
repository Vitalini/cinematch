import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

/** A row that opens something else: its name, a quiet line under it and a chevron. The list has the class `link-rows`. A `long` line has room for two lines before it is known, and shows no more; a screen reader reads all of it. */
export function LinkRow({ name, value, long = false, testId, ...to }: { name: string; value?: string; long?: boolean; testId?: string } & ({ href: string } | { onPress(): void })) {
  const content = (
    <>
      <span className="link-row-text">
        <span className="link-row-name">{name}</span>
        {value && <span className={long ? 'link-row-value link-row-long' : 'link-row-value'}>{value}</span>}
      </span>
      <ChevronRight className="icon" aria-hidden="true" />
    </>
  );
  return (
    <li>
      {'href' in to ? (
        <Link className="link-row" href={to.href} data-testid={testId}>
          {content}
        </Link>
      ) : (
        <button type="button" className="link-row" onClick={to.onPress} data-testid={testId}>
          {content}
        </button>
      )}
    </li>
  );
}
