import type { NextConfig } from 'next';

const config: NextConfig = {
  // A second build folder lets the e2e build run while a production server serves `.next`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Native and WASM packages stay outside the bundle and load once per server process.
  serverExternalPackages: ['@electric-sql/pglite', '@electric-sql/pglite-pgvector', '@huggingface/transformers', 'onnxruntime-node', 'pg'],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
