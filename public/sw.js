// CineMatch service worker: makes the app installable. Pages and API calls always go to the
// network, because picks depend on the local server; nothing is cached.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
