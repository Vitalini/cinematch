import type { NextConfig } from 'next';

const config: NextConfig = {
  // Native and WASM packages stay outside the bundle and load once per server process.
  serverExternalPackages: ['@electric-sql/pglite', '@electric-sql/pglite-pgvector', '@huggingface/transformers', 'onnxruntime-node', 'pg'],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
