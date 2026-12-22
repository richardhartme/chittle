import Anthropic, { AuthenticationError } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { AutoParseableBetaOutputFormat } from "@anthropic-ai/sdk/lib/beta-parser";
import type {
  BetaMessage,
  BetaOutputConfig,
  BetaTextBlockParam,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { z } from "zod";

import { redactForLogs } from "@/lib/logging";

/** Lets the API re-run a declined request on a fallback model it picks by the refusal's category. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** Default Claude model used for judging, Role Brief extraction, and Progress insights. */
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

export type ClaudeEffort = Exclude<BetaOutputConfig["effort"], null | undefined>;

/** Raised when Anthropic rejects the supplied API key (HTTP 401). Never carries the raw key. */
export class ClaudeAuthError extends Error {
  constructor(message = "Anthropic rejected the key.") {
    super(message);
    this.name = "ClaudeAuthError";
  }
}

/** Raised when Claude declines a request (`stop_reason === "refusal"`). */
export class ClaudeRefusalError extends Error {
  constructor(message = "Claude declined the request.") {
    super(message);
    this.name = "ClaudeRefusalError";
  }
}

export type StructuredRequestOptions<S extends z.ZodType> = {
  schema: S;
  model?: string;
  maxTokens: number;
  system: string;
  /** Cache the system prompt ephemerally across requests sharing the same system instructions. */
  cacheSystem?: boolean;
  content: string;
  effort?: ClaudeEffort;
  /** Enable adaptive thinking (defaults to true; disable for models such as Haiku). */
  thinking?: boolean;
  /** Enable server-side fallback beta (defaults to true). */
  fallbacks?: boolean;
};

export type AskClaudeStructuredOptions<S extends z.ZodType> = StructuredRequestOptions<S> & {
  apiKey: string;
  timeoutMs: number;
};

const formatCache = new WeakMap<z.ZodType, AutoParseableBetaOutputFormat<unknown>>();

function outputFormatFor<S extends z.ZodType>(schema: S): AutoParseableBetaOutputFormat<z.infer<S>> {
  let format = formatCache.get(schema);
  if (!format) {
    format = betaZodOutputFormat(schema);
    formatCache.set(schema, format);
  }
  return format as AutoParseableBetaOutputFormat<z.infer<S>>;
}

/**
 * Builds the Anthropic beta message request for a structured-output call. Passes only the JSON
 * schema (not the SDK parse hook) so callers inspect `stop_reason` for refusals before parsing.
 */
export function buildStructuredRequest<S extends z.ZodType>({
  schema,
  model = DEFAULT_CLAUDE_MODEL,
  maxTokens,
  system,
  cacheSystem = false,
  content,
  effort,
  thinking = true,
  fallbacks = true,
}: StructuredRequestOptions<S>) {
  const format = outputFormatFor(schema);
  const systemBlock: BetaTextBlockParam = cacheSystem
    ? { type: "text", text: system, cache_control: { type: "ephemeral" } }
    : { type: "text", text: system };

  return {
    model,
    max_tokens: maxTokens,
    ...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
    ...(thinking ? { thinking: { type: "adaptive" as const } } : {}),
    // The schema alone, without the helper's parse hook: the stream would otherwise parse on its own
    // and throw on a refusal's partial output before stop_reason could be checked.
    output_config: {
      ...(effort ? { effort } : {}),
      format: { type: format.type, schema: format.schema },
    },
    system: [systemBlock],
    messages: [{ role: "user" as const, content }],
  } satisfies MessageCreateParamsNonStreaming;
}

/**
 * Streams one structured-output request with zero automatic retries (`maxRetries: 0`, per ADR 0002),
 * handles authentication errors and refusals with typed errors, redacts the API key before any
 * unexpected error escapes, and parses the final reply against the Zod schema.
 */
export async function askClaudeStructured<S extends z.ZodType>({
  apiKey,
  timeoutMs,
  ...requestOptions
}: AskClaudeStructuredOptions<S>): Promise<z.infer<S>> {
  const format = outputFormatFor(requestOptions.schema);
  const request = buildStructuredRequest(requestOptions);
  const client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });

  let message: BetaMessage;
  try {
    message = await client.beta.messages.stream(request).finalMessage();
  } catch (err) {
    if (err instanceof AuthenticationError) throw new ClaudeAuthError();
    throw new Error(redactForLogs(err, [apiKey]));
  }

  if (message.stop_reason === "refusal") throw new ClaudeRefusalError();
  return format.parse(replyText(message));
}

/** The text of a finished reply, ready to parse against its schema. Throws if Claude stopped early. */
function replyText(message: BetaMessage): string {
  if (message.stop_reason !== "end_turn") throw new Error(`Claude stopped early: ${message.stop_reason}`);
  return message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
}
