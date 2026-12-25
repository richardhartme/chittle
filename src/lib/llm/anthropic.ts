import type { z } from "zod";

import { askClaudeStructured, ClaudeAuthError, ClaudeRefusalError, DEFAULT_CLAUDE_MODEL } from "@/lib/claude";

import { LlmAuthError, LlmRefusalError } from "./errors";
import type { LlmEffort } from "./types";

export type AskAnthropicOptions<S extends z.ZodType> = {
  apiKey: string;
  schema: S;
  model?: string;
  maxTokens: number;
  system: string;
  cacheSystem?: boolean;
  content: string;
  effort?: LlmEffort;
  thinking?: boolean;
  fallbacks?: boolean;
  timeoutMs: number;
};

export async function askAnthropicStructured<S extends z.ZodType>({
  model = DEFAULT_CLAUDE_MODEL,
  ...options
}: AskAnthropicOptions<S>): Promise<z.infer<S>> {
  try {
    return await askClaudeStructured({ ...options, model });
  } catch (err) {
    if (err instanceof ClaudeAuthError) throw new LlmAuthError("anthropic");
    if (err instanceof ClaudeRefusalError) throw new LlmRefusalError("anthropic");
    throw err;
  }
}
