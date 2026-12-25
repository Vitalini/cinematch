'use client';

import { THEMES } from '../app/theme.ts';
import { t } from '../i18n/index.ts';
import { RadioGroup } from './RadioGroup.tsx';
import { applyTheme, useTheme } from './theme-choice.ts';

const OPTIONS = THEMES.map((value) => ({ value, label: t.theme[value] }));

/** System, Light or Dark: the change shows at once. Nothing is chosen until the stored choice is read. */
export function ThemeControl() {
  return <RadioGroup legend={t.theme.legend} options={OPTIONS} value={useTheme()} onChange={applyTheme} testId="appearance" />;
}
