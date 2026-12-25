import { AuthenticationError as AnthropicAuthError } from "@anthropic-ai/sdk";
import { AuthenticationError as OpenAIAuthError } from "openai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { claudeFails, claudeReplies, resetClaudeMock, stream as claudeStream } from "@/test/claude";
import { openaiFails, openaiReplies, resetOpenAIMock, stream as openaiStream } from "@/test/openai";

import { askStructured, DEFAULT_LLM_MODELS, LlmAuthError, LlmRefusalError, topicModelForProvider } from ".";

vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

const sampleSchema = z.object({ answer: z.string() });

beforeEach(() => {
  resetClaudeMock();
  resetOpenAIMock();
});

describe("pinned models", () => {
  it("exposes curated flagship and topic models per provider", () => {
    expect(DEFAULT_LLM_MODELS).toEqual({
      anthropic: "claude-opus-5-5",
      openai: "gpt-5.4",
    });
    expect(topicModelForProvider("openai")).toBe("gpt-5-mini");
    expect(topicModelForProvider("anthropic")).toBe("claude-haiku-4-5-20251001");
  });
});

describe("askStructured", () => {
  it("dispatches to Anthropic with Anthropic defaults and maps auth/refusal errors", async () => {
    claudeReplies({ answer: "From Claude." });

    const result = await askStructured({
      provider: "anthropic",
      apiKey: "sk-ant-key",
      schema: sampleSchema,
      maxTokens: 2048,
      system: "System",
      content: "User",
      timeoutMs: 30_000,
    });

    expect(result).toEqual({ answer: "From Claude." });
    expect(claudeStream).toHaveBeenCalledTimes(1);
    expect(openaiStream).not.toHaveBeenCalled();

    claudeFails(new AnthropicAuthError(401, { type: "error" }, "bad sk-ant-key", new Headers()));
    const authErr = await askStructured({
      provider: "anthropic",
      apiKey: "sk-ant-key",
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      timeoutMs: 30_000,
    }).catch((e) => e);
    expect(authErr).toBeInstanceOf(LlmAuthError);
    expect(authErr.provider).toBe("anthropic");
    expect(authErr.message).toBe("Anthropic rejected the key.");

    claudeReplies("Nope", "refusal");
    const refusalErr = await askStructured({
      provider: "anthropic",
      apiKey: "sk-ant-key",
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      timeoutMs: 30_000,
    }).catch((e) => e);
    expect(refusalErr).toBeInstanceOf(LlmRefusalError);
    expect(refusalErr.provider).toBe("anthropic");
    expect(refusalErr.message).toBe("Anthropic declined the request.");
  });

  it("dispatches to OpenAI with OpenAI defaults and maps auth errors", async () => {
    openaiReplies({ answer: "From OpenAI." });

    const result = await askStructured({
      provider: "openai",
      apiKey: "sk-proj-key",
      schema: sampleSchema,
      maxTokens: 2048,
      system: "System",
      content: "User",
      effort: "high",
      timeoutMs: 30_000,
    });

    expect(result).toEqual({ answer: "From OpenAI." });
    expect(openaiStream).toHaveBeenCalledTimes(1);
    expect(claudeStream).not.toHaveBeenCalled();

    openaiFails(new OpenAIAuthError(401, { error: "bad" }, "bad sk-proj-key", new Headers()));
    const authErr = await askStructured({
      provider: "openai",
      apiKey: "sk-proj-key",
      schema: sampleSchema,
      maxTokens: 1000,
      system: "System",
      content: "User",
      timeoutMs: 30_000,
    }).catch((e) => e);
    expect(authErr).toBeInstanceOf(LlmAuthError);
    expect(authErr.provider).toBe("openai");
    expect(authErr.message).toBe("OpenAI rejected the key.");
  });
});
