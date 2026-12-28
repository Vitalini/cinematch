/** Opens the database and loads the language model when the server starts, not on the first request. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  // Tag every request with its socket peer: the local checks of the admin and the public API read it. Of the
  // requests that wait for this start, it reaches the first one of each HTTP socket. One over HTTPS (dev
  // only) or queued behind another on its socket stays untagged, so it is refused.
  const { installPeerTag } = await import('./server/admin/peer.ts');
  installPeerTag();
  const { accessConfig } = await import('./server/admin/http.ts');
  accessConfig();
  const { warmUp } = await import('./server/runtime.ts');
  warmUp();
}
