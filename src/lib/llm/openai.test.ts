import OpenAI, { AuthenticationError, InternalServerError } from "openai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { coachInsightsSchema, scoringSchema } from "@/lib/assessment/judgement";
import { progressInsightSchema } from "@/lib/progress-insight/generate";
import { roleBriefExtractionSchema } from "@/lib/roles/extract";
import { generatedTopicsSchema } from "@/lib/topics/generate";
import { openaiFails, openaiIncomplete, openaiRefuses, openaiReplies, resetOpenAIMock, stream } from "@/test/openai";

import { LlmAuthError, LlmRefusalError } from "./errors";
import { askOpenAIStructured, buildOpenAIStructuredRequest, toStrictJsonSchema } from "./openai";

vi.mock("@/db", () => ({ db: {} }));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

const sampleSchema = z.object({ answer: z.string() });

/** Recursively asserts that every object node in a JSON Schema meets OpenAI strict-mode rules. */
function assertStrictJsonSchema(node: unknown, path = "$"): void {
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  expect(obj.$schema, `${path} should not include $schema`).toBeUndefined();

  if (obj.type === "object" || obj.properties) {
    expect(obj.additionalProperties, `${path}.additionalProperties must be false`).toBe(false);
    const props = (obj.properties ?? {}) as Record<string, unknown>;
    const propKeys = Object.keys(props);
    expect(obj.required, `${path}.required must include all properties`).toEqual(expect.arrayContaining(propKeys));
    expect((obj.required as string[]).length, `${path}.required length must match properties`).toBe(propKeys.length);
    for (const [key, child] of Object.entries(props)) {
      assertStrictJsonSchema(child, `${path}.properties.${key}`);
    }
  }

  if (obj.items) assertStrictJsonSchema(obj.items, `${path}.items`);
  for (const key of ["anyOf", "oneOf", "allOf"] as const) {
    if (Array.isArray(obj[key])) {
      obj[key].forEach((child, idx) => assertStrictJsonSchema(child, `${path}.${key}[${idx}]`));
    }
  }
  for (const defsKey of ["$defs", "definitions"] as const) {
    if (obj[defsKey] && typeof obj[defsKey] === "object") {
      for (const [name, child] of Object.entries(obj[defsKey] as Record<string, unknown>)) {
        assertStrictJsonSchema(child, `${path}.${defsKey}.${name}`);
      }
    }
  }
}

beforeEach(() => {
  resetOpenAIMock();
});

describe("toStrictJsonSchema", () => {
  it("produces valid OpenAI strict JSON schemas for all production Zod schemas", () => {
    const schemas = [
      ["scoringSchema", scoringSchema],
      ["coachInsightsSchema", coachInsightsSchema],
      ["roleBriefExtractionSchema", roleBriefExtractionSchema],
      ["progressInsightSchema", progressInsightSchema],
      ["generatedTopicsSchema", generatedTopicsSchema],
    ] as const;

    for (const [name, schema] of schemas) {
      const jsonSchema = toStrictJsonSchema(schema);
      assertStrictJsonSchema(jsonSchema, name);
      // Cached by WeakMap per schema instance.
      expect(toStrictJsonSchema(schema)).toBe(jsonSchema);
    }
  });
});

describe("buildOpenAIStructuredRequest", () => {
  it("sets model, instructions, input, max_output_tokens, strict json_schema format, and reasoning effort", () => {
    const request = buildOpenAIStructuredRequest({
      schema: sampleSchema,
      maxTokens: 16_000,
      system: "You are a helpful coach.",
      content: "Assess this answer.",
      effort: "high",
    });

    expect(request.model).toBe("gpt-5.4");
    expect(request.instructions).toBe("You are a helpful coach.");
    expect(request.input).toBe("Assess this answer.");
    expect(request.max_output_tokens).toBe(16_000);
    expect(request.reasoning).toEqual({ effort: "high" });
    expect(request.text).toEqual({
      format: {
        type: "json_schema",
        name: "structured_response",
        strict: true,
        schema: {
          type: "object",
          properties: { answer: { type: "string" } },
          required: ["answer"],
          additionalProperties: false,
        },
      },
    });
  });

  it("sets minimal reasoning when thinking is false", () => {
    const request = buildOpenAIStructuredRequest({
      schema: sampleSchema,
      model: "gpt-5-mini",
      maxTokens: 1500,
      system: "Topic generator",
      content: "Write 5 topics.",
      effort: "low",
      thinking: false,
    });

    expect(request.model).toBe("gpt-5-mini");
    expect(request.reasoning).toEqual({ effort: "minimal" });
  });
});

describe("askOpenAIStructured", () => {
  it("constructs OpenAI with maxRetries: 0, timeout, and apiKey, and parses the structured reply", async () => {
    openaiReplies({ answer: "Lead with the outcome." });

    const result = await askOpenAIStructured({
      schema: sampleSchema,
      maxTokens: 2048,
      system: "Coach prompt",
      content: "Transcript",
      apiKey: "sk-proj-speaker-secret",
      timeoutMs: 45_000,
    });

    expect(result).toEqual({ answer: "Lead with the outcome." });
    expect(OpenAI).toHaveBeenCalledWith({
      apiKey: "sk-proj-speaker-secret",
      timeout: 45_000,
      maxRetries: 0,
    });
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it("throws LlmRefusalError('openai') before JSON parsing when output contains a refusal item", async () => {
    openaiRefuses("I cannot assess this.");

    const err = await askOpenAIStructured({
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      apiKey: "sk-proj-key",
      timeoutMs: 30_000,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(LlmRefusalError);
    expect(err.provider).toBe("openai");
    expect(err.message).toBe("OpenAI declined the request.");
  });

  it("throws LlmAuthError('openai') without leaking the API key on HTTP 401 AuthenticationError", async () => {
    openaiFails(new AuthenticationError(401, { error: "invalid" }, "invalid sk-proj-secret-key", new Headers()));

    const err = await askOpenAIStructured({
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      apiKey: "sk-proj-secret-key",
      timeoutMs: 30_000,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(LlmAuthError);
    expect(err.provider).toBe("openai");
    expect(err.message).toBe("OpenAI rejected the key.");
    expect(err.message).not.toContain("sk-proj-secret-key");
  });

  it("throws a clean early-stop error when response status is incomplete", async () => {
    openaiIncomplete("max_output_tokens", '{"answer": "cut off');

    await expect(
      askOpenAIStructured({
        schema: sampleSchema,
        maxTokens: 1000,
        system: "System",
        content: "User",
        apiKey: "sk-proj-key",
        timeoutMs: 30_000,
      }),
    ).rejects.toThrow(/stopped early: incomplete \(max_output_tokens\)/i);
  });

  it("redacts the API key from unexpected errors before rethrowing", async () => {
    openaiFails(new InternalServerError(500, undefined, "upstream error for sk-proj-very-secret", new Headers()));

    const err = await askOpenAIStructured({
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      apiKey: "sk-proj-very-secret",
      timeoutMs: 30_000,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain("[redacted]");
    expect(err.message).not.toContain("sk-proj-very-secret");
  });
});
