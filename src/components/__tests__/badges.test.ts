import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { badgeKey, Badges, newlyEarned, sortBadges, type Badge } from '../Badges.tsx';

const badge = (themeId: Badge['themeId'], kind: Badge['kind'], count: number): Badge => ({ themeId, kind, count, goal: 10, earned: count >= 10 });

describe('theme badges', () => {
  const badges = [badge('comedy', 'rated', 3), badge('comedy', 'loved', 0), badge('drama', 'rated', 12), badge('drama', 'loved', 7), badge('thriller', 'rated', 7)];

  it('puts earned badges first, then the closest to their goal, then the registry order', () => {
    expect(sortBadges(badges).map(badgeKey)).toEqual(['drama:rated', 'drama:loved', 'thriller:rated', 'comedy:rated', 'comedy:loved']);
  });

  it('finds the badges earned since the last count', () => {
    const before = [badge('drama', 'rated', 9), badge('drama', 'loved', 10)];
    const after = [badge('drama', 'rated', 10), badge('drama', 'loved', 10)];
    expect(newlyEarned(before, after).map(badgeKey)).toEqual(['drama:rated']);
    expect(newlyEarned(after, after)).toEqual([]);
  });

  it('shows the name, the progress capped at the goal and the earned state, six at first', () => {
    const many = [...badges, badge('crime', 'rated', 1), badge('crime', 'loved', 0)];
    const html = renderToStaticMarkup(createElement(Badges, { badges: many, celebrate: new Set(['drama:rated']) }));
    expect(html.match(/data-testid="badge"/g)).toHaveLength(6);
    expect(html).toContain('data-badge="drama:rated" data-earned="true" data-celebrate="true"');
    expect(html).toContain('data-badge="drama:loved" data-earned="false"');
    expect(html).toContain('>Drama Explorer<');
    expect(html).toContain('>Rate 10 dramas<');
    expect(html).toContain('data-testid="badge-progress">10/10<');
    expect(html).toContain('data-testid="badge-progress">7/10<');
    expect(html).toContain('Show all 7');
  });

  it('shows nothing when no theme is visible', () => {
    expect(renderToStaticMarkup(createElement(Badges, { badges: [] }))).toBe('');
  });
});
