import { t } from '../i18n/index.ts';

/** Says that a field has taken its last letter, so a longer paste is not cut in silence. It stands in a live region. */
export const FieldFull = ({ text, max }: { text: string; max: number }) =>
  text.length >= max && (
    <p className="note" data-testid="text-full">
      {t.fieldFull(max)}
    </p>
  );
