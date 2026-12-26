import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { childrenRule, minorRule } from '../age.ts';
import { buildFilters, childOk, familyFilm, LESS_KNOWN_MAX_POP, passesFilters } from '../filters.ts';
import { keepsGenres } from '../mmr.ts';
import type { Candidate, RecommendInput, RecommendResult } from '../types.ts';
import { fixtureCandidates } from './fixture-source.ts';

/** The whole result except the engine version and the weights, which may change. */
const comparable = ({ engineVersion: _version, weights: _weights, ...rest }: RecommendResult) => rest;

/** True when a kids rule acts on a request: company "kids" or a viewer under 13. */
const kidsRule = (i: RecommendInput) => i.request.company === 'kids' || childrenRule(minorRule(i.profile.viewer));

/**
 * Compares each row with the frozen snapshot file, which is read and never written. A row the kids
 * rule acts on changed by design when "kids" became the family signal, so it is checked by
 * property instead: at most five picks, no film twice, every pick of `candidates` passes the
 * With-kids rule (company "kids") and the child rule (a viewer under 13). The rows that ask for less
 * widely known films changed by design too, when the ask became a limit: every pick is under its bound. So did
 * the rows with a seed, when its genres came to order the neighbours: the page is full, every pick
 * passes the filters, and the films that keep the seed's genres stand first.
 */
export function expectSnapshotRows(
  file: URL,
  rows: ReadonlyArray<{ name: string; input: RecommendInput; result: RecommendResult }>,
  candidates: readonly Candidate[] = fixtureCandidates,
): void {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const snapshot = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  expect(rows.map((r) => r.name).sort()).toEqual(Object.keys(snapshot).sort());
  for (const { name, input, result } of rows) {
    if (!kidsRule(input) && !input.request.lesserKnown && !input.request.seed) {
      expect(JSON.stringify(comparable(result), null, 1), name).toBe(JSON.stringify(snapshot[name], null, 1));
      continue;
    }
    const ids = result.items.map((i) => i.filmId);
    expect(ids.length, name).toBeLessThanOrEqual(5);
    expect(new Set(ids).size, name).toBe(ids.length);
    if (input.request.seed) {
      const seed = byId.get(input.request.seed.filmId)!;
      const films = ids.map((id) => byId.get(id)!);
      const keeps = films.map((candidate) => keepsGenres(seed)({ candidate }));
      expect(films.every((c) => passesFilters(c, buildFilters(input, seed))), name).toBe(true);
      if (!kidsRule(input)) expect(ids.length, name).toBe(5);
      expect(keeps, name).toEqual([...keeps].sort((a, b) => Number(b) - Number(a)));
    }
    const { childAge } = minorRule(input.profile.viewer);
    for (const id of ids) {
      if (input.request.lesserKnown) expect(byId.get(id)!.popPct, `${name}: ${id}`).toBeLessThanOrEqual(LESS_KNOWN_MAX_POP);
      if (input.request.company === 'kids') expect(familyFilm(byId.get(id)!), `${name}: ${id}`).toBe(true);
      if (childAge != null) expect(childOk(byId.get(id)!, childAge), `${name}: ${id}`).toBe(true);
    }
  }
}
