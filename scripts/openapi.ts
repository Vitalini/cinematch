/** Writes the OpenAPI description of the public API to docs/openapi/public-v1.json: npm run openapi */
import { writeFileSync } from 'node:fs';
import { fromRoot } from '../src/paths.ts';
import { openApiText } from '../src/server/public/openapi.ts';

writeFileSync(fromRoot('docs', 'openapi', 'public-v1.json'), openApiText());
