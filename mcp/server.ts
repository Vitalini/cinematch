import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { callApi, CallFailed } from './api-client.ts';
import { TOOLS } from './tools.ts';

/**
 * The MCP server: a client of the public HTTP API of a running CineMatch app. It opens no catalogue
 * and no profile. Standard output carries the protocol only.
 *
 *   npm run --silent mcp        # CINEMATCH_URL names the app, default http://localhost:4310
 */
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

serveStdio(
  () => {
    const server = new McpServer({ name: 'cinematch', version }, { capabilities: { tools: {} } });
    for (const { name, title, description, input: inputSchema, output, method, path } of TOOLS) {
      const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
      server.registerTool(name, { title, description, inputSchema, outputSchema: output, annotations }, async (input, ctx) => {
        try {
          // The SDK writes the text block from the structured content.
          return { structuredContent: await callApi(process.env.CINEMATCH_URL, { method, path, input, output }, ctx.mcpReq.signal) };
        } catch (err) {
          // Another error is a mistake in this program, and its message is not for the model.
          const text = err instanceof CallFailed ? err.message : 'The CineMatch MCP server failed on this call.';
          return { content: [{ type: 'text', text }], isError: true };
        }
      });
    }
    return server;
  },
  { onerror: (err) => console.error(`[cinematch] mcp ${err.name}`) },
);
