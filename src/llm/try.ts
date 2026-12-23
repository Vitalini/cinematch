/**
 * A smoke test of the optional LLM layer with a real key: one parse call and one "why" call,
 * no database and no model.
 *
 *   LLM_ENABLED=true ANTHROPIC_API_KEY=... npm run llm:try -- "a dark thriller under two hours"
 */
import { isMain, runCli } from '../cli.ts';
import { loadEnv } from '../config/env.ts';
import { llmFromEnv, llmOffReason } from './client.ts';
import { llmExplain } from './explain.ts';
import { PARSE_SYSTEM, PARSE_TOOL, parsedQuerySchema } from './parse-query.ts';

if (isMain(import.meta.url)) {
  runCli(async () => {
    const env = loadEnv();
    const off = llmOffReason(env);
    if (off) {
      console.log(`SKIP: ${off}`);
      return;
    }
    const llm = llmFromEnv(env)!;
    const text = process.argv.slice(2).join(' ') || 'something like Arrival but lighter, under two hours, for a date';
    const parsed = await llm.callTool({ system: PARSE_SYSTEM, user: text, tool: PARSE_TOOL, schema: parsedQuerySchema, maxTokens: 1024 });
    console.log(`parse (${llm.model}): ${parsed ? JSON.stringify(parsed) : 'fallback to the rules'}`);
    const sample = { filmId: 'Q1', title: 'Sample Film', year: 2016, runtimeMin: 116, genres: ['Science fiction'], reasons: ['Dark tone and slow pace.'], lead: ['dark', 'slow'] };
    const why = await llmExplain([sample], llm);
    console.log(`why: ${why?.get('Q1') ?? 'template line kept'}`);
    if (!parsed || !why?.size) process.exitCode = 1;
  });
}
