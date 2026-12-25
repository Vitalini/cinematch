import type { SeedModifier } from './types.ts';

/** How the films a request asks for may differ from its seed. */
export const MODIFIERS = ['lighter', 'darker', 'shorter', 'faster', 'newer'] as const satisfies readonly SeedModifier[];
