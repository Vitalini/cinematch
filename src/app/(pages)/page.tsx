import { headers } from 'next/headers';
import { Tonight } from '../../components/Tonight.tsx';
import { seedFilm } from '../../server/api.ts';
import { getRuntime } from '../../server/runtime.ts';
import { signedProfileId } from '../../server/session.ts';

/** `?like=<film id>` opens the picks close to that film; one the age rule of the profile refuses is an unknown film. */
export default async function TonightPage({ searchParams }: { searchParams: Promise<{ like?: string | string[] }> }) {
  const { like } = await searchParams;
  if (like === undefined) return <Tonight />;
  const rt = await getRuntime();
  const film = typeof like === 'string' ? await seedFilm(rt, signedProfileId(rt, { headers: await headers() }), like) : null;
  return <Tonight like={film} unknown={!film} />;
}
