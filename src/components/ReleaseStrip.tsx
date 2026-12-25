'use client';

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { ProfileReleaseItem } from '../server/releases.ts';
import { closeStrip, newFilms, noteListed } from './visits.ts';

/**
 * Over the question of Tonight: how many films joined the list since the visit before (`before`).
 * It lies on the picture, so it moves nothing. It counts only films this profile sees, and after
 * Close it stays away until another film joins.
 */
export function ReleaseStrip({ films, before, onShow }: { films: readonly ProfileReleaseItem[]; before: number | null; onShow(): void }) {
  const [closed, setClosed] = useState(false);
  useEffect(() => noteListed(films), [films]);
  const count = closed ? 0 : newFilms(films, before);
  if (before == null || count === 0) return null;
  const close = () => {
    closeStrip(films);
    setClosed(true);
    document.getElementById('tonight-title')?.focus({ preventScroll: true });
  };
  return (
    <div className="release-strip" data-testid="release-strip">
      <p role="status">{t.releases.newFilms(count, before)}</p>
      <button type="button" className="link-button" onClick={onShow}>
        {t.releases.show}
      </button>
      <button type="button" className="link-button" aria-label={t.releases.close} onClick={close}>
        <X className="icon" aria-hidden="true" />
      </button>
    </div>
  );
}
