import { describe, expect, it } from 'vitest';
import { checkEngineBeatsBaselines } from '../gate.ts';

const rows = (engine: number, popular: number, genre: number) => [
  { system: 'engine', precision5: engine },
  { system: 'popular', precision5: popular },
  { system: 'genre', precision5: genre },
];

describe('evaluation gate', () => {
  it('passes only when the engine beats both baselines', () => {
    expect(checkEngineBeatsBaselines(rows(0.5, 0.2, 0.4))).toMatch(/^golden P@5 engine > baselines: OK/);
    expect(() => checkEngineBeatsBaselines(rows(0.4, 0.2, 0.45))).toThrow('does not beat genre 0.450');
    expect(() => checkEngineBeatsBaselines(rows(0.4, 0.4, 0.1))).toThrow('does not beat popular 0.400');
  });
});
