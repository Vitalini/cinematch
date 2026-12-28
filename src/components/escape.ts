import type { KeyboardEvent } from 'react';

/** Whether this key closes the open part it was pressed in: Escape, unless it is meant for the open list of a select there. */
export const closesOnEscape = (e: KeyboardEvent): boolean => e.key === 'Escape' && !(CSS.supports('selector(:open)') && (e.target as Element).matches('select:open'));
