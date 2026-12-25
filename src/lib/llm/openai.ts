import OpenAI, { AuthenticationError } from "openai";
import type { ResponseCreateAndStreamParams } from "openai/lib/responses/ResponseStream";
import type { Response as OpenAIResponse } from "openai/resources/responses/responses";
import { z } from "zod";

import { redactForLogs } from "@/lib/logging";

import { LlmAuthError, LlmRefusalError } from "./errors";
import type { LlmEffort } from "./types";

export const DEFAULT_OPENAI_MODEL = "gpt-5.4";
export const DEFAULT_OPENAI_TOPIC_MODEL = "gpt-5-mini";

export type OpenAIStructuredRequestOptions<S extends z.ZodType> = {
  schema: S;
  model?: string;
  maxTokens: number;
  system: string;
  content: string;
  effort?: LlmEffort;
  /** Enable reasoning (defaults to true; disable for fast models such as gpt-5-mini topic generation). */
  thinking?: boolean;
  schemaName?: string;
};

export type AskOpenAIStructuredOptions<S extends z.ZodType> = OpenAIStructuredRequestOptions<S> & {
  apiKey: string;
  timeoutMs: number;
};

const strictSchemaCache = new WeakMap<z.ZodType, Record<string, unknown>>();

function enforceStrictObjectSchema(node: unknown): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) enforceStrictObjectSchema(item);
    return;
  }

  const obj = node as Record<string, unknown>;
  delete obj.$schema;

  if (obj.type === "object" || (obj.properties && typeof obj.properties === "object")) {
    const props = (obj.properties ?? {}) as Record<string, unknown>;
    obj.additionalProperties = false;
    obj.required = Object.keys(props);
    for (const child of Object.values(props)) enforceStrictObjectSchema(child);
  }

  if (obj.items) enforceStrictObjectSchema(obj.items);
  for (const key of ["anyOf", "oneOf", "allOf"] as const) {
    if (Array.isArray(obj[key])) enforceStrictObjectSchema(obj[key]);
  }
  for (const defsKey of ["$defs", "definitions"] as const) {
    if (obj[defsKey] && typeof obj[defsKey] === "object") {
      for (const child of Object.values(obj[defsKey] as Record<string, unknown>)) {
        enforceStrictObjectSchema(child);
      }
    }
  }
}

/**
 * Converts a Zod v4 schema into an OpenAI strict JSON Schema (cached per schema instance),
 * guaranteeing `additionalProperties: false` and every property listed in `required`.
 */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const cached = strictSchemaCache.get(schema);
  if (cached) return cached;

  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  enforceStrictObjectSchema(jsonSchema);
  strictSchemaCache.set(schema, jsonSchema);
  return jsonSchema;
}

/** Builds an OpenAI Responses API streaming request with strict structured JSON Schema output. */
export function buildOpenAIStructuredRequest<S extends z.ZodType>({
  schema,
  model = DEFAULT_OPENAI_MODEL,
  maxTokens,
  system,
  content,
  effort,
  thinking = true,
  schemaName = "structured_response",
}: OpenAIStructuredRequestOptions<S>): ResponseCreateAndStreamParams {
  return {
    model,
    instructions: system,
    input: content,
    max_output_tokens: maxTokens,
    ...(thinking === false ? { reasoning: { effort: "minimal" } } : effort ? { reasoning: { effort } } : {}),
    text: {
      format: {
        type: "json_schema",
        name: schemaName,
        strict: true,
        schema: toStrictJsonSchema(schema),
      },
    },
  };
}

function hasRefusal(response: OpenAIResponse): boolean {
  for (const item of response.output ?? []) {
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type === "refusal") return true;
    }
  }
  return false;
}

/**
 * Streams one OpenAI Responses API structured-output request with zero automatic retries
 * (`maxRetries: 0`, per ADR 0002), checks for refusals and incomplete responses before parsing,
 * maps 401 auth errors to `LlmAuthError("openai")`, and redacts the API key on unexpected errors.
 */
export async function askOpenAIStructured<S extends z.ZodType>({
  apiKey,
  timeoutMs,
  ...requestOptions
}: AskOpenAIStructuredOptions<S>): Promise<z.infer<S>> {
  const request = buildOpenAIStructuredRequest(requestOptions);
  const client = new OpenAI({ apiKey, timeout: timeoutMs, maxRetries: 0 });

  let response: OpenAIResponse;
  try {
    response = await client.responses.stream(request).finalResponse();
  } catch (err) {
    if (err instanceof AuthenticationError) throw new LlmAuthError("openai");
    throw new Error(redactForLogs(err, [apiKey]));
  }

  if (hasRefusal(response)) throw new LlmRefusalError("openai");

  if (response.status !== "completed") {
    const reason = response.incomplete_details?.reason;
    throw new Error(
      reason ? `OpenAI stopped early: ${response.status} (${reason})` : `OpenAI stopped early: ${response.status}`,
    );
  }

  const text = response.output_text;
  if (!text) throw new Error("OpenAI returned an empty response.");

  return requestOptions.schema.parse(JSON.parse(text));
}
