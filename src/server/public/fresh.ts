import { recentWindow } from '../../data/releases/window.ts';
import { freshWindow } from '../../engine/fresh.ts';
import { requestDay } from '../request-day.ts';
import { rankPublic } from './rank.ts';
import { commonFields, json } from './respond.ts';
import type { Operation } from './route.ts';
import { DEFAULT_BAND, freshRequest, type FreshAnswer } from './schemas.ts';

/** `POST /api/public/v1/fresh`: picks among the films of the last two years, or among the last cinema releases. */
export const fresh: Operation<typeof freshRequest> = {
  name: 'fresh',
  slot: 'engine',
  request: freshRequest,
  async answer(rt, { cinemaRelease, mood, ageBand, taste, exclude, k }) {
    const band = ageBand ?? DEFAULT_BAND;
    const today = requestDay();
    const window = cinemaRelease ? recentWindow(today) : freshWindow(today);
    const explicit = cinemaRelease ? { onlyIds: await rt.cinemaReleases(band, today) } : { released: window };
    const { items, ignoredIds } = await rankPublic(rt, { body: { moodId: mood, exclude, k }, explicit, taste, band, today });
    return json({ items, window: { from: window.from, to: window.to }, ...commonFields(rt, ageBand), ignoredIds } satisfies FreshAnswer);
  },
};
