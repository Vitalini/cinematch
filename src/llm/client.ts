import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import type { Env } from '../config/env.ts';

export const DEFAULT_MODEL = 'claude-haiku-5-5';
export const DEFAULT_DAILY_CALL_CAP = 300;
/** Every runtime call gives up after this long, and the request falls back to the rules and templates. */
export const CALL_TIMEOUT_MS = 4000;

export interface LlmConfig {
  apiKey: string;
  model: string;
  dailyCallCap: number;
  timeoutMs: number;
}

/** Why the LLM layers are off, or null when both the flag and the key are set. */
export function llmOffReason(env: Pick<Env, 'ANTHROPIC_API_KEY' | 'LLM_ENABLED'>): string | null {
  if (!env.ANTHROPIC_API_KEY) return 'ANTHROPIC_API_KEY not set';
  if (!env.LLM_ENABLED) return 'LLM_ENABLED is not true';
  return null;
}

/** The LLM settings, or null unless `LLM_ENABLED` is true and a key is set. */
export function llmConfig(env: Env): LlmConfig | null {
  if (llmOffReason(env)) return null;
  return {
    apiKey: env.ANTHROPIC_API_KEY!,
    model: env.LLM_MODEL ?? DEFAULT_MODEL,
    dailyCallCap: env.LLM_DAILY_CALL_CAP ?? DEFAULT_DAILY_CALL_CAP,
    timeoutMs: CALL_TIMEOUT_MS,
  };
}

/** One forced tool call: the model must answer through `tool`, and `schema` validates its input. */
export interface ToolCall<T> {
  system: string;
  user: string;
  tool: Anthropic.Tool;
  schema: z.ZodType<T>;
  maxTokens: number;
}

export interface Llm {
  readonly model: string;
  /** The validated tool input, or null on the daily cap, a timeout, an API error or a malformed answer. */
  callTool<T>(call: ToolCall<T>): Promise<T | null>;
  readonly stats: { calls: number; fallbacks: number };
}

export interface LlmOptions {
  /** Replaces the network, for tests. */
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (line: string) => void;
}

function failure(err: unknown): string {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (err instanceof Anthropic.APIError) return `HTTP ${err.status ?? 'error'}`;
  return err instanceof Error ? err.message : String(err);
}

/** A runtime LLM client: one attempt per call, a per-day call cap and a hard timeout. */
export function createLlm(config: LlmConfig, opts: LlmOptions = {}): Llm {
  const client = new Anthropic({ apiKey: config.apiKey, fetch: opts.fetch, maxRetries: 0, timeout: config.timeoutMs });
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? ((line: string) => console.warn(line));
  const stats = { calls: 0, fallbacks: 0 };
  let day = '';
  let used = 0;

  const fallback = (reason: string) => {
    stats.fallbacks++;
    log(`[cinematch] llm fallback: ${reason}`);
    return null;
  };

  return {
    model: config.model,
    stats,
    async callTool<T>(call: ToolCall<T>): Promise<T | null> {
      const today = now().toISOString().slice(0, 10);
      if (today !== day) [day, used] = [today, 0];
      if (used >= config.dailyCallCap) return fallback('daily call cap reached');
      used++;
      stats.calls++;
      let message: Anthropic.Message;
      try {
        message = await client.messages.create({
          model: config.model,
          max_tokens: call.maxTokens,
          system: call.system,
          messages: [{ role: 'user', content: call.user }],
          tools: [call.tool],
          tool_choice: { type: 'tool', name: call.tool.name },
          output_config: { effort: 'low' },
        });
      } catch (err) {
        return fallback(failure(err));
      }
      if (message.stop_reason !== 'tool_use') return fallback(`stop reason ${message.stop_reason}`);
      const block = message.content.find((b) => b.type === 'tool_use' && b.name === call.tool.name);
      const parsed = call.schema.safeParse(block?.type === 'tool_use' ? block.input : undefined);
      return parsed.success ? parsed.data : fallback('malformed tool input');
    },
  };
}

/** The process LLM client from the environment, or null when the layer is off. */
export function llmFromEnv(env: Env, opts: LlmOptions = {}): Llm | null {
  const config = llmConfig(env);
  return config ? createLlm(config, opts) : null;
}
