import { writeFileSync } from 'node:fs';
import { isMain, runCli } from '../src/cli.ts';
import { embedPrompts } from '../src/data/axes/zero-shot.ts';
import { getEmbedder } from '../src/data/embed/model.ts';
import { textHash } from '../src/data/wikipedia/text.ts';
import { encodeVector, FIXTURE_EMBEDDINGS_PATH, fixtureText, readFixture, type FixtureEmbeddings } from '../src/db/load-fixture.ts';

/** Regenerates the committed fixture vectors from our own synopses and prompts. */
export async function fixtureEmbeddings(): Promise<FixtureEmbeddings> {
  const embedder = await getEmbedder();
  const films = readFixture();
  const texts = films.map(fixtureText);
  const vectors = await embedder.embed(texts);
  const prompts = await embedPrompts(embedder);
  return {
    model: embedder.model,
    dim: embedder.dim,
    films: Object.fromEntries(films.map((f, i) => [f.id, { text_hash: textHash(texts[i]!), vector: encodeVector(vectors[i]!) }])),
    prompts: Object.fromEntries([...prompts].map(([t, v]) => [t, encodeVector(v)])),
  };
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const out = await fixtureEmbeddings();
    writeFileSync(FIXTURE_EMBEDDINGS_PATH, JSON.stringify(out, null, 1) + '\n');
    console.log(`fixture embeddings: ${Object.keys(out.films).length} films, ${Object.keys(out.prompts).length} prompts`);
  });
}
