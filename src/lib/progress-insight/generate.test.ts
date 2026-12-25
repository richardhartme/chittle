import Anthropic, { AuthenticationError } from "@anthropic-ai/sdk";
import OpenAI, { AuthenticationError as OpenAIAuthError } from "openai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LlmAuthError, LlmRefusalError } from "@/lib/llm";
import { claudeFails, claudeReplies, resetClaudeMock } from "@/test/claude";
import { openaiFails, openaiRefuses, openaiReplies, resetOpenAIMock, stream as openaiStream } from "@/test/openai";

import type { ProgressInsightAssessment } from "./context";
import { buildProgressInsightRequest, generateProgressInsight } from "./generate";

vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

beforeEach(() => {
  resetClaudeMock();
  resetOpenAIMock();
});

const scores = {
  substance: 120,
  structure: 130,
  conciseness: 100,
  confidence: 70,
  pronunciation: 90,
  fillerRate: 70,
  pace: 60,
};

const assessment = (overrides: Partial<ProgressInsightAssessment> = {}): ProgressInsightAssessment => ({
  date: new Date(Date.UTC(2026, 10, 3, 9)),
  category: "Behavioural",
  framework: "star",
  total: 640,
  scores,
  areasToImprove: ["Open with your point", "Cut the hedges"],
  ...overrides,
});

const context = {
  assessments: [
    assessment(),
    assessment({
      date: new Date(Date.UTC(2026, 10, 5, 9)),
      category: "Project / Technical Walkthrough",
      framework: "context_tradeoffs_outcome",
      total: 712,
      scores: { ...scores, structure: 180 },
      areasToImprove: ["Land the ending"],
    }),
  ],
  focusVotes: [
    { area: "Cut the hedges", vote: "up" as const },
    { area: "Slow down", vote: "down" as const },
  ],
};

const userMessage = () => buildProgressInsightRequest(context).messages[0].content as string;
const systemPrompt = () =>
  (buildProgressInsightRequest(context).system as { text: string }[]).map((b) => b.text).join("\n");

describe("buildProgressInsightRequest", () => {
  it("asks claude-opus-5-5 for a single insight string as structured output", () => {
    const request = buildProgressInsightRequest(context);

    expect(request.model).toBe("claude-opus-5-5");
    expect(request.output_config.format).toMatchObject({
      type: "json_schema",
      schema: { type: "object", properties: { insight: { type: "string" } }, required: ["insight"] },
    });
  });

  it("gives each assessment's date, category, framework, total and dimension scores, in order", () => {
    const message = userMessage();

    const first = message.indexOf("3 Nov 2026");
    const second = message.indexOf("5 Nov 2026");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);
    expect(message).toMatch(/3 Nov 2026.*Behavioural \(STAR\).*640\/1000/);
    expect(message).toMatch(
      /5 Nov 2026.*Project \/ Technical Walkthrough \(Context \/ Trade-offs \/ Execution \/ Outcome\).*712\/1000/,
    );
    expect(message).toContain("Substance & Role Fit 120/200");
    expect(message).toContain("Shape 130/200");
    expect(message).toContain("Shape 180/200");
    expect(message).toContain("Fluency 70/125");
    expect(message).toContain("Rhythm 60/100");
  });

  it("gives each assessment's areas to improve and the speaker's focus votes", () => {
    const message = userMessage();

    expect(message).toContain("Open with your point; Cut the hedges");
    expect(message).toContain("Land the ending");
    expect(message).toMatch(/Areas I want to work on:\n- Cut the hedges/);
    expect(message).toMatch(/Feedback I didn't find useful:\n- Slow down/);
  });

  it("asks for one specific, number-backed observation of 1–3 sentences in British English", () => {
    const system = systemPrompt();

    expect(system).toContain("1–3 sentences");
    expect(system).toMatch(/numbers/);
    expect(system).toContain("British English");
    expect(system).toMatch(/categor/);
    expect(system).toMatch(/up-voted|want to work on/);
  });
});

describe("generateProgressInsight", () => {
  it("calls Anthropic with maxRetries: 0 and maps auth and refusal errors to typed LLM errors", async () => {
    claudeReplies({ insight: "  Your Shape jumped by 50 points.  " });

    expect(await generateProgressInsight(context, { provider: "anthropic", key: "sk-ant-key" })).toBe(
      "Your Shape jumped by 50 points.",
    );
    expect(Anthropic).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-ant-key", maxRetries: 0 }));

    claudeFails(new AuthenticationError(401, undefined, "bad key", new Headers()));
    await expect(generateProgressInsight(context, { provider: "anthropic", key: "sk-ant-bad" })).rejects.toBeInstanceOf(
      LlmAuthError,
    );

    claudeReplies("Declined", "refusal");
    await expect(generateProgressInsight(context, { provider: "anthropic", key: "sk-ant-key" })).rejects.toBeInstanceOf(
      LlmRefusalError,
    );
  });

  it("calls OpenAI gpt-5.4 with maxRetries: 0 and maps auth and refusal errors", async () => {
    openaiReplies({ insight: "  Your Fluency rose steadily.  " });

    expect(await generateProgressInsight(context, { provider: "openai", key: "sk-proj-key" })).toBe(
      "Your Fluency rose steadily.",
    );
    expect(OpenAI).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-proj-key", maxRetries: 0 }));
    expect(openaiStream.mock.calls[0][0]).toMatchObject({ model: "gpt-5.4" });

    openaiFails(new OpenAIAuthError(401, undefined, "bad key", new Headers()));
    await expect(generateProgressInsight(context, { provider: "openai", key: "sk-proj-bad" })).rejects.toBeInstanceOf(
      LlmAuthError,
    );

    openaiRefuses();
    await expect(generateProgressInsight(context, { provider: "openai", key: "sk-proj-key" })).rejects.toBeInstanceOf(
      LlmRefusalError,
    );
  });
});
