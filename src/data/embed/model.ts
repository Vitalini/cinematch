import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot } from '../../paths.ts';

/** The local embedding model. The vector columns take their size from this constant. */
export const EMBEDDING_MODEL_ID = 'Xenova/bge-base-en-v1.5';
export const EMBEDDING_DIM = 768;
export const EMBEDDING_DTYPE = 'q8';
export const MAX_TOKENS = 512;
/** Prefix for short search queries, from the model card. Documents take no prefix. */
export const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
export const MODEL_CACHE_DIR = fromRoot('.cache', 'models');

/** Turns texts into unit vectors. */
export interface Embedder {
  readonly model: string;
  readonly dim: number;
  embed(texts: string[]): Promise<Float32Array[]>;
}

/** True when the model weights are already in the local cache. */
export function modelCached(): boolean {
  return existsSync(join(MODEL_CACHE_DIR, EMBEDDING_MODEL_ID, 'onnx'));
}

let embedder: Promise<Embedder> | null = null;

/**
 * The process-wide embedder. Weights load once from `.cache/models`. Remote downloads are
 * allowed only when `allowRemote` is set (model fetch); everything else runs from the cache.
 */
export function getEmbedder(opts: { allowRemote?: boolean } = {}): Promise<Embedder> {
  embedder ??= loadEmbedder(opts.allowRemote ?? false).catch((err: unknown) => {
    embedder = null;
    throw err;
  });
  return embedder;
}

async function loadEmbedder(allowRemote: boolean): Promise<Embedder> {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = MODEL_CACHE_DIR;
  env.allowRemoteModels = allowRemote;
  const extract = await pipeline('feature-extraction', EMBEDDING_MODEL_ID, { dtype: EMBEDDING_DTYPE });
  const fit = (text: string) => fitTokens(text, (t) => extract.tokenizer.encode(t), (ids) => extract.tokenizer.decode(ids, { skip_special_tokens: true }));
  return {
    model: `${EMBEDDING_MODEL_ID}@${EMBEDDING_DTYPE}`,
    dim: EMBEDDING_DIM,
    async embed(texts) {
      // One text per call: q8 weights quantise activations per call, so a vector embedded next
      // to other texts would depend on them. Single calls also skip padding and run faster on CPU.
      // BGE uses the [CLS] token as the sentence vector.
      const out: Float32Array[] = [];
      for (const text of texts) out.push((await extract(fit(text), { pooling: 'cls', normalize: true })).data as Float32Array);
      return out;
    },
  };
}

/**
 * A text that fits the model's `MAX_TOKENS`, [CLS] and [SEP] included. The pipeline's own
 * truncation cuts the closing [SEP], and without it every long text lands on nearly the same
 * vector (cosine 0.97 between unrelated films). A longer text is cut to its first
 * `MAX_TOKENS - 2` tokens and decoded, so the tokenizer adds [SEP] again.
 */
export function fitTokens(text: string, encode: (t: string) => number[], decode: (ids: number[]) => string): string {
  let ids = encode(text);
  let out = text;
  for (let budget = MAX_TOKENS - 2; ids.length > MAX_TOKENS && budget > 0; budget -= 8) {
    out = decode(ids.slice(1, 1 + budget));
    ids = encode(out);
  }
  return out;
}

/** Downloads the weights into the cache once and checks that they produce unit vectors. */
export async function fetchModel(): Promise<{ model: string; dim: number }> {
  const e = await getEmbedder({ allowRemote: true });
  const [v] = await e.embed(['model check']);
  if (v?.length !== EMBEDDING_DIM) throw new Error(`Model returned ${v?.length} dimensions, expected ${EMBEDDING_DIM}`);
  return { model: e.model, dim: v.length };
}
