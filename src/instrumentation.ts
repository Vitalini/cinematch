/** Opens the database and loads the language model when the server starts, not on the first request. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  const { warmUp } = await import('./server/runtime.ts');
  warmUp();
}
