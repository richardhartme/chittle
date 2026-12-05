import { describe, expect, it } from "vitest";

import type { CoachInsights } from "@/lib/assessment/score";

import { coachInsightsFileName, coachInsightsMarkdown } from "./coach-insights-markdown";

const insights: CoachInsights = {
  summary: "Lead with what you did; the result was buried at the end.",
  howYouSaidIt: ["You described the old system.", "You said you led the migration."],
  betterOrder: ["You led the migration.", "The old system was slowing everyone down."],
  orderExplanation: "Lead with what you did, so the result lands straight after it.",
  tryOpeningWith: "I led the migration that finished two weeks early.",
  shorterWays: [
    {
      original: "So basically what happened was that we were kind of behind.",
      shorter: "We were behind.",
      savedWords: 8,
    },
    { original: "We did it really fast.", shorter: "We did it fast.", savedWords: 1 },
  ],
  idealVersion: [
    { step: "Situation", text: "Our old billing system was slowing every release." },
    { step: "Result", text: "We finished two weeks early." },
  ],
};

describe("coachInsightsMarkdown", () => {
  it("writes every part of the coach insights in the drawer's order, headed by the topic", () => {
    expect(coachInsightsMarkdown(insights, "Tell me about a project")).toBe(`# Coach insights: Tell me about a project

Lead with what you did; the result was buried at the end.

## Your order

1. You described the old system.
2. You said you led the migration.

## Better order

1. You led the migration.
2. The old system was slowing everyone down.

Lead with what you did, so the result lands straight after it.

## Try opening with

> “I led the migration that finished two weeks early.”

## Shorter ways to say it

- ~~So basically what happened was that we were kind of behind.~~ → We were behind. _(saved 8 words)_
- ~~We did it really fast.~~ → We did it fast. _(saved 1 word)_

## Ideal version

### Situation

Our old billing system was slowing every release.

### Result

We finished two weeks early.
`);
  });

  it("leaves out the summary and Shorter ways when an assessment has neither", () => {
    const markdown = coachInsightsMarkdown({ ...insights, summary: undefined, shorterWays: [] }, "Topic");

    expect(markdown).toMatch(/^# Coach insights: Topic\n\n## Your order\n/);
    expect(markdown).not.toContain("Shorter ways");
  });
});

describe("coachInsightsFileName", () => {
  it("names the file after the topic", () => {
    expect(coachInsightsFileName("Tell me about a project you're proud of!")).toBe(
      "tell-me-about-a-project-you-re-proud-of-coach-insights.md",
    );
  });

  it("keeps long topics to a short name", () => {
    expect(coachInsightsFileName("Describe ".repeat(20))).toBe(
      "describe-describe-describe-describe-describe-describe-descri-coach-insights.md",
    );
  });

  it("falls back to a plain name when the topic has no letters or digits", () => {
    expect(coachInsightsFileName("¿¡…!?")).toBe("coach-insights.md");
  });
});
