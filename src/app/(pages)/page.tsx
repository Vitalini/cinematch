import { Tonight } from '../../components/Tonight.tsx';
import { seedFilm } from '../../server/api.ts';
import { getRuntime } from '../../server/runtime.ts';

/** `?like=<film id>` opens the picks close to that film. */
export default async function TonightPage({ searchParams }: { searchParams: Promise<{ like?: string | string[] }> }) {
  const { like } = await searchParams;
  if (like === undefined) return <Tonight />;
  const film = typeof like === 'string' ? await seedFilm(await getRuntime(), like) : null;
  return <Tonight like={film} unknown={!film} />;
}
