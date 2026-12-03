import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Understood } from '../../server/recommend-service.ts';
import { UnderstoodChips } from '../UnderstoodChips.tsx';

const render = (understood: Understood) => renderToStaticMarkup(createElement(UnderstoodChips, { understood }));

describe('understood chips', () => {
  it('names the never genres and the ceiling that apply', () => {
    const html = render({ company: 'solo', moodId: 'scary', without: ['horror', 'thriller'], ceiling: 'gentle' });
    expect(html).toContain(`data-testid="understood-without">${t.understood.without(`${t.themes.horror.label} and ${t.themes.thriller.label}`)}<`);
    expect(html).toContain(`data-testid="understood-ceiling">${t.understood.ceiling.gentle}<`);
  });

  it('shows neither without answers that apply', () => {
    const html = render({ company: 'solo', moodId: 'scary' });
    expect(html).not.toContain('understood-without');
    expect(html).not.toContain('understood-ceiling');
  });
});
