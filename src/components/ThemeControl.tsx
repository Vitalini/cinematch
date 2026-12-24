'use client';

import { useEffect, useState } from 'react';
import { THEMES, type ThemeChoice } from '../app/theme.ts';
import { t } from '../i18n/index.ts';
import { RadioGroup } from './RadioGroup.tsx';
import { applyTheme, readTheme } from './theme-choice.ts';

const OPTIONS = THEMES.map((value) => ({ value, label: t.theme[value] }));

/** System, Light or Dark: the change shows at once. Nothing is chosen until the stored choice is read. */
export function ThemeControl() {
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  useEffect(() => setChoice(readTheme()), []);
  const choose = (next: ThemeChoice) => {
    setChoice(next);
    applyTheme(next);
  };
  return <RadioGroup legend={t.theme.legend} options={OPTIONS} value={choice} onChange={choose} testId="appearance" />;
}
