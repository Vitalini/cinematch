import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { Tonight } from '../Tonight.tsx';
import { forgetRequest, keepRequest, lastRequest } from '../tonight-session.ts';

const render = () => renderToStaticMarkup(createElement(Tonight));

describe('the last request of a visit', () => {
  afterEach(forgetRequest);

  it('is none until one is kept, and none again once forgotten', () => {
    expect(lastRequest()).toBeNull();
    const request = { query: { kind: 'mood', moodId: 'cozy' }, runtime: '120', company: 'solo', preset: null } as const;
    keepRequest(request);
    expect(lastRequest()).toEqual(request);
    forgetRequest();
    expect(lastRequest()).toBeNull();
  });

  it('opens Tonight folded, with the mood and the limits in the bar', () => {
    expect(render()).not.toContain('folded-request');
    keepRequest({ query: { kind: 'mood', moodId: 'cozy' }, runtime: '120', company: 'solo', preset: null });
    const html = render();
    expect(html).toContain('data-testid="folded-name">Cozy<');
    expect(html).toContain('Solo · up to 120 min');
    expect(html).toMatch(/<button[^>]*data-testid="request-change">Change</);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*data-mood="cozy"/);
  });

  it('quotes a typed request in the bar and keeps it in the field', () => {
    keepRequest({ query: { kind: 'text', text: 'like Arrival, but newer' }, runtime: 'any', company: null, preset: null });
    const html = render();
    expect(html).toContain('data-testid="folded-name">“like Arrival, but newer”<');
    expect(html).toMatch(/<button[^>]*data-testid="request-change">Edit</);
    expect(html).toContain('value="like Arrival, but newer"');
  });
});
