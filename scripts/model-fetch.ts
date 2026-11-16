import { isMain, runCli } from '../src/cli.ts';
import { fetchModel } from '../src/data/embed/model.ts';

if (isMain(import.meta.url)) {
  runCli(async () => {
    const r = await fetchModel();
    console.log(`model ${r.model} ready, ${r.dim} dimensions`);
  });
}
