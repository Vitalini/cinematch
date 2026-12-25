'use client';

import { useEffect } from 'react';
import './fresh-page.ts';

/** Registers the service worker in production builds, which makes the app installable. */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
