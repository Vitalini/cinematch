'use client';

import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';

/**
 * Says that a field has taken its last letter, so a longer paste is not cut in silence. It stands in a live
 * region. `field` is the id of the input. A browser keeps no half of a character: a paste cut inside an emoji
 * leaves the text short of `max`, so the note also stays for the text that such a cut left.
 */
export function FieldFull({ field, text, max }: { field: string; text: string; max: number }) {
  const [cut, setCut] = useState<string | null>(null);
  useEffect(() => {
    const input = document.getElementById(field) as HTMLInputElement;
    let timer: ReturnType<typeof setTimeout>;
    const onBeforeInput = (e: InputEvent) => {
      const added = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
      const kept = input.value.length - (input.selectionEnd! - input.selectionStart!);
      const over = kept + added.length > max;
      clearTimeout(timer);
      timer = setTimeout(() => setCut(over ? input.value : null));
    };
    input.addEventListener('beforeinput', onBeforeInput);
    return () => {
      clearTimeout(timer);
      input.removeEventListener('beforeinput', onBeforeInput);
    };
  }, [field, max]);
  return (
    (text.length >= max || (text !== '' && text === cut)) && (
      <p className="note" data-testid="text-full">
        {t.fieldFull(max)}
      </p>
    )
  );
}
