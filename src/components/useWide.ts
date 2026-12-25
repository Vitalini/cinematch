import { useSyncExternalStore } from 'react';

const laptop = () => matchMedia('(min-width: 1000px)');
const subscribe = (listener: () => void) => {
  const media = laptop();
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
};

/** Whether the page has its laptop layout; false until the browser is asked. */
export const useWide = () => useSyncExternalStore(subscribe, () => laptop().matches, () => false);
