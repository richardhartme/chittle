import type { z } from "zod";

import type { LlmProvider } from "@/db/schema";
import { DEFAULT_CLAUDE_MODEL } from "@/lib/claude";
import { env } from "@/lib/env";

import { askAnthropicStructured } from "./anthropic";
import { LlmAuthError, LlmRefusalError } from "./errors";
import {
  askOpenAIStructured,
  buildOpenAIStructuredRequest,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_OPENAI_TOPIC_MODEL,
  toStrictJsonSchema,
} from "./openai";
import type { LlmCredentials, LlmEffort } from "./types";

/** Pinned flagship model per AI provider for Assessment, Role Brief extraction, and Progress insight. */
export const DEFAULT_LLM_MODELS: Record<LlmProvider, string> = {
  anthropic: DEFAULT_CLAUDE_MODEL,
  openai: DEFAULT_OPENAI_MODEL,
};

/** Pinned fast/topic model per AI provider for private role-tailored topic generation. */
export function topicModelForProvider(provider: LlmProvider): string {
  return provider === "openai" ? DEFAULT_OPENAI_TOPIC_MODEL : env.topicModel;
}

export type AskStructuredOptions<S extends z.ZodType> = {
  provider: LlmProvider;
  apiKey: string;
  schema: S;
  model?: string;
  maxTokens: number;
  system: string;
  /** Cache the system prompt ephemerally on providers that support explicit caching (Anthropic). */
  cacheSystem?: boolean;
  content: string;
  effort?: LlmEffort;
  /** Enable adaptive thinking / reasoning (defaults to true; disable for fast topic models). */
  thinking?: boolean;
  /** Enable provider server-side fallback beta where supported (Anthropic). */
  fallbacks?: boolean;
  timeoutMs: number;
};

/**
 * Provider-agnostic structured-output LLM call backed by Anthropic (`beta.messages.stream`) and
 * OpenAI (`responses.stream`), always with `maxRetries: 0`, refusal inspection before parsing,
 * typed `LlmAuthError`/`LlmRefusalError`, and API key redaction in errors.
 */
export async function askStructured<S extends z.ZodType>(options: AskStructuredOptions<S>): Promise<z.infer<S>> {
  const { provider, ...rest } = options;
  if (provider === "openai") {
    return askOpenAIStructured({
      ...rest,
      model: rest.model ?? DEFAULT_LLM_MODELS.openai,
    });
  }
  return askAnthropicStructured({
    ...rest,
    model: rest.model ?? DEFAULT_LLM_MODELS.anthropic,
  });
}

export {
  buildOpenAIStructuredRequest,
  LlmAuthError,
  LlmRefusalError,
  toStrictJsonSchema,
  type LlmCredentials,
  type LlmEffort,
};
