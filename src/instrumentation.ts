/** Opens the database and loads the language model when the server starts, not on the first request. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  // Tag every request with its socket peer, also those that wait for this start: the local checks of the
  // admin and the public API read it.
  const { installPeerTag } = await import('./server/admin/peer.ts');
  installPeerTag();
  const { accessConfig } = await import('./server/admin/http.ts');
  accessConfig();
  const { warmUp } = await import('./server/runtime.ts');
  warmUp();
}
