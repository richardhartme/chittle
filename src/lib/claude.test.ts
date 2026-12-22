import Anthropic, { AuthenticationError, InternalServerError } from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { claudeFails, claudeReplies, resetClaudeMock, stream } from "@/test/claude";

import {
  askClaudeStructured,
  buildStructuredRequest,
  ClaudeAuthError,
  ClaudeRefusalError,
  DEFAULT_CLAUDE_MODEL,
  FALLBACK_BETA,
} from "./claude";

vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));

const sampleSchema = z.object({ answer: z.string() });

beforeEach(() => {
  resetClaudeMock();
});

describe("buildStructuredRequest", () => {
  it("builds a structured-output request with defaults for model, fallbacks, and adaptive thinking", () => {
    const request = buildStructuredRequest({
      schema: sampleSchema,
      maxTokens: 4096,
      system: "You are a helpful coach.",
      content: "Assess this answer.",
    });

    expect(request.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(request.max_tokens).toBe(4096);
    expect(request.betas).toEqual([FALLBACK_BETA]);
    expect(request.fallbacks).toBe("default");
    expect(request.thinking).toEqual({ type: "adaptive" });
    expect(request.output_config).toMatchObject({
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: { answer: { type: "string" } },
          required: ["answer"],
        },
      },
    });
    expect(request.output_config.effort).toBeUndefined();
    expect(request.system).toEqual([{ type: "text", text: "You are a helpful coach." }]);
    expect(request.messages).toEqual([{ role: "user", content: "Assess this answer." }]);
  });

  it("supports ephemeral system-prompt caching, custom effort, custom model, and disabling thinking", () => {
    const request = buildStructuredRequest({
      schema: sampleSchema,
      model: "claude-haiku-4-5-20251001",
      maxTokens: 1500,
      system: "Static system prompt",
      cacheSystem: true,
      content: "User content",
      effort: "high",
      thinking: false,
    });

    expect(request.model).toBe("claude-haiku-4-5-20251001");
    expect(request.thinking).toBeUndefined();
    expect(request.output_config.effort).toBe("high");
    expect(request.system).toEqual([
      { type: "text", text: "Static system prompt", cache_control: { type: "ephemeral" } },
    ]);
  });
});

describe("askClaudeStructured", () => {
  it("always constructs Anthropic with maxRetries: 0, passes timeout and apiKey, and parses the structured reply", async () => {
    claudeReplies({ answer: "Lead with the outcome." });

    const result = await askClaudeStructured({
      schema: sampleSchema,
      maxTokens: 2048,
      system: "Coach prompt",
      content: "Transcript",
      apiKey: "sk-ant-speaker-secret",
      timeoutMs: 45_000,
    });

    expect(result).toEqual({ answer: "Lead with the outcome." });
    expect(Anthropic).toHaveBeenCalledWith({
      apiKey: "sk-ant-speaker-secret",
      timeout: 45_000,
      maxRetries: 0,
    });
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it("throws ClaudeAuthError without leaking the API key when Anthropic rejects the key", async () => {
    claudeFails(new AuthenticationError(401, { type: "error" }, "invalid sk-ant-secret-key", new Headers()));

    const promise = askClaudeStructured({
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      apiKey: "sk-ant-secret-key",
      timeoutMs: 30_000,
    });

    await expect(promise).rejects.toBeInstanceOf(ClaudeAuthError);
    await expect(promise).rejects.not.toThrow(/sk-ant-secret-key/);
  });

  it("throws ClaudeRefusalError when stop_reason is refusal before parsing JSON", async () => {
    claudeReplies("I cannot comply.", "refusal");

    await expect(
      askClaudeStructured({
        schema: sampleSchema,
        maxTokens: 1000,
        system: "System",
        content: "User",
        apiKey: "sk-ant-key",
        timeoutMs: 30_000,
      }),
    ).rejects.toBeInstanceOf(ClaudeRefusalError);
  });

  it("throws when Claude stops early for non-refusal reasons", async () => {
    claudeReplies('{"answer": "cut off', "max_tokens");

    await expect(
      askClaudeStructured({
        schema: sampleSchema,
        maxTokens: 1000,
        system: "System",
        content: "User",
        apiKey: "sk-ant-key",
        timeoutMs: 30_000,
      }),
    ).rejects.toThrow(/stopped early: max_tokens/i);
  });

  it("redacts the API key from unexpected errors before rethrowing", async () => {
    claudeFails(new InternalServerError(500, undefined, "upstream error for sk-ant-very-secret", new Headers()));

    const err = await askClaudeStructured({
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      apiKey: "sk-ant-very-secret",
      timeoutMs: 30_000,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain("[redacted]");
    expect(err.message).not.toContain("sk-ant-very-secret");
  });
});
