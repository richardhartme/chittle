import { describe, expect, it } from "vitest";

import { CUSTOM_TOPIC_LENGTH, customTopicText } from "@/lib/practice";
import { judgementFixture, wordsOf } from "@/test/judgement";

import type { Judgement } from "./judgement";
import { measure } from "./measure";
import { scoreJudgement } from "./score";

// 20 words, one of them Deepgram's filler "um": 5 fillers per 100 words, which scores 85 of 125 on its own.
const words = wordsOf("Um, I think the plan is sort of good, you know, and I think we should ship it right now.");
const durationSeconds = 30;
const measured = {
  ...measure(words, durationSeconds),
  scores: { pace: 80, fillerRate: 85, pronunciation: 111 },
  subScores: { pauseTiming: 45, wordsPerMinute: 35 },
};

const score = (judgement = judgementFixture()) => scoreJudgement({ judgement, measured, words, durationSeconds });

describe("scoreJudgement", () => {
  it("rounds judged scores and clamps them to their sub-score's range", () => {
    const judgement = judgementFixture();
    judgement.substance.specificityAndOwnership.score = 99; // max 70
    judgement.substance.measurableImpact.score = 80; // max 65
    judgement.substance.roleAndQuestionFit.score = -2;
    judgement.structure.logicalSequence.score = 80; // max 40
    judgement.structure.transitions.score = -5;
    judgement.structure.signposting.score = 33.6;
    judgement.conciseness.wordEconomy.score = 100; // max 50
    judgement.confidence.assertiveness.score = Number.NaN;

    const { judged, scores } = score(judgement);

    expect(judged.dimensions.substance.subScores).toMatchObject({
      specificityAndOwnership: { score: 70 },
      measurableImpact: { score: 65 },
      roleAndQuestionFit: { score: 0 },
    });
    expect(judged.dimensions.structure.subScores).toMatchObject({
      logicalSequence: { score: 40 },
      transitions: { score: 0 },
      signposting: { score: 34 },
      openingQuality: { score: 40 },
    });
    expect(judged.dimensions.conciseness.subScores.wordEconomy.score).toBe(50);
    expect(judged.dimensions.confidence.subScores.assertiveness.score).toBe(0);
    expect(scores).toMatchObject({ substance: 135, structure: 154, conciseness: 130, confidence: 40 });
  });

  it("caps hedge counts at the times each phrase actually occurs, dropping phrases that never do", () => {
    const { judged } = score(
      judgementFixture({
        hedges: [
          { phrase: "I think", count: 5 },
          { phrase: "Sort of", count: 1 },
          { phrase: "probably", count: 2 },
        ],
      }),
    );

    expect(judged.hedges).toEqual({
      total: 3,
      perMinute: 6,
      breakdown: [
        { phrase: "i think", count: 2 },
        { phrase: "sort of", count: 1 },
      ],
    });
  });

  it("adds the discourse fillers actually in the transcript to the filler count and rescores Fluency", () => {
    const { judged, scores } = score(
      judgementFixture({
        discourseFillers: [
          { phrase: "you know", count: 3 },
          { phrase: "like", count: 2 }, // never said
          { phrase: "um", count: 1 }, // already counted by Deepgram
        ],
      }),
    );

    expect(judged.fillers).toEqual({
      total: 2,
      perMinute: 4,
      per100Words: 10,
      breakdown: [
        { word: "um", count: 1 },
        { word: "you know", count: 1 },
      ],
    });
    expect(scores.fillerRate).toBe(45);
    expect(judged.dimensions.fillerRate.subScores.fillerFrequency.score).toBe(45);
  });

  it("takes the measured scores for Clarity and Rhythm, and sums every dimension into the total", () => {
    const judgement = judgementFixture();
    judgement.substance.specificityAndOwnership.score = 55;
    judgement.structure.closingQuality.score = 35;
    judgement.conciseness.sentenceLength.score = 30;

    const { scores, total, judged } = score(judgement);

    // Substance 55 + 40 + 40, Shape 40×4 + 35, Brevity 40 + 40 + 30, Conviction 40 + 40, then measured 111, 85 and 80.
    expect(scores).toEqual({
      substance: 135,
      structure: 195,
      conciseness: 110,
      confidence: 80,
      pronunciation: 111,
      fillerRate: 85,
      pace: 80,
    });
    expect(total).toBe(796);
    expect(judged.dimensions.pace.subScores).toEqual({
      pauseTiming: { score: 45, feedback: "Measured feedback." },
      wordsPerMinute: { score: 35, feedback: "Measured feedback." },
    });
  });

  it("keeps the Interviewer Bar Signal and trimmed rationale", () => {
    const { judged } = score(
      judgementFixture({
        barSignal: "exceeds_bar",
        barRationale: "  Strong Staff-level ownership and concrete latency numbers.  ",
      }),
    );

    expect(judged.barSignal).toBe("exceeds_bar");
    expect(judged.barRationale).toBe("Strong Staff-level ownership and concrete latency numbers.");
  });

  it("keeps up to 3 trimmed, non-empty, deduplicated follow-up questions", () => {
    const { judged } = score(
      judgementFixture({
        followUpQuestions: [
          "  What specific latency metric improved after shipping?  ",
          "   ",
          "What specific latency metric improved after shipping?",
          "How did you handle pushback from stakeholders?",
          "What trade-offs did you reject?",
          "A fourth question that should be trimmed out?",
        ],
      }),
    );

    expect(judged.followUpQuestions).toEqual([
      "What specific latency metric improved after shipping?",
      "How did you handle pushback from stakeholders?",
      "What trade-offs did you reject?",
    ]);
  });

  it("keeps the feedback text, with at most 3 strengths and 4 areas to improve", () => {
    const { judged } = score(
      judgementFixture({
        strengths: ["One", "Two", "Three", "Four"],
        areasToImprove: ["A", "B", "C", "D", "E"],
        redundantPhrases: ["right now"],
      }),
    );

    expect(judged).toMatchObject({
      overview: "A clear answer that could open more strongly.",
      strengths: ["One", "Two", "Three"],
      areasToImprove: ["A", "B", "C", "D"],
      redundantPhrases: ["right now"],
    });
    expect(judged.dimensions.structure.summary).toBe("Structure summary.");
  });

  describe("coach insights", () => {
    const withShorterWays = (shorterWays: Judgement["coachInsights"]["shorterWays"]) =>
      score(judgementFixture({ coachInsights: { ...judgementFixture().coachInsights, shorterWays } })).judged
        .coachInsights;

    it("works out how many words each shorter way saves", () => {
      const insights = withShorterWays([{ original: "I think we should ship it right now.", shorter: "Ship it now." }]);

      expect(insights?.shorterWays).toEqual([
        { original: "I think we should ship it right now.", shorter: "Ship it now.", savedWords: 5 },
      ]);
    });

    it("drops shorter ways whose original sentence wasn't spoken, allowing for punctuation and spacing", () => {
      const insights = withShorterWays([
        { original: "We should never ship it.", shorter: "Don't ship it." },
        { original: "the plan is  sort of good — you know", shorter: "The plan is good." },
        { original: "", shorter: "Nothing." },
      ]);

      expect(insights?.shorterWays).toEqual([
        { original: "the plan is  sort of good — you know", shorter: "The plan is good.", savedWords: 4 },
      ]);
    });

    it("keeps at most 4 shorter ways, and only those that save words", () => {
      const insights = withShorterWays([
        { original: "I think we should ship it right now.", shorter: "I think that we should ship it right now." },
        { original: "the plan is sort of good", shorter: "the plan is kind of good" },
        ...["Um, I think", "I think the plan", "sort of good", "you know, and I think", "ship it right now"].map(
          (original) => ({
            original,
            shorter: "Yes.",
          }),
        ),
      ]);

      expect(insights?.shorterWays.map((way) => way.original)).toEqual([
        "Um, I think",
        "I think the plan",
        "sort of good",
        "you know, and I think",
      ]);
    });

    it("takes any quotation marks off the suggested opening, which is shown in quotes", () => {
      const opening = (tryOpeningWith: string) =>
        score(judgementFixture({ coachInsights: { ...judgementFixture().coachInsights, tryOpeningWith } })).judged
          .coachInsights?.tryOpeningWith;

      expect(opening("“We should ship it now.”")).toBe("We should ship it now.");
      expect(opening(' "Ship it." ')).toBe("Ship it.");
      expect(opening("Ship the “new” plan.")).toBe("Ship the “new” plan.");
    });

    it("matches hedges, discourse fillers, and shorter ways across multi-token words and punctuation-only tokens", () => {
      const trickyWords = [
        { word: "I", punctuated_word: "I", start: 0, end: 0.2, confidence: 0.95 },
        { word: "—", punctuated_word: "—", start: 0.2, end: 0.25, confidence: 0.95 },
        { word: "think", punctuated_word: "think", start: 0.25, end: 0.5, confidence: 0.95 },
        { word: "e.g.", punctuated_word: "e.g.", start: 0.5, end: 0.8, confidence: 0.95 },
        { word: "foo/bar", punctuated_word: "foo/bar", start: 0.8, end: 1.2, confidence: 0.95 },
        { word: "you", punctuated_word: "you", start: 1.2, end: 1.4, confidence: 0.95 },
        { word: "...", punctuated_word: "...", start: 1.4, end: 1.45, confidence: 0.95 },
        { word: "know", punctuated_word: "know.", start: 1.45, end: 1.7, confidence: 0.95 },
      ];
      const trickyMeasured = measure(trickyWords, 10);
      const { judged } = scoreJudgement({
        judgement: judgementFixture({
          hedges: [{ phrase: "I think", count: 1 }],
          discourseFillers: [{ phrase: "you know", count: 1 }],
          coachInsights: {
            ...judgementFixture().coachInsights,
            shorterWays: [{ original: "I think e.g. foo/bar you know", shorter: "Use foo/bar." }],
          },
        }),
        measured: trickyMeasured,
        words: trickyWords,
        durationSeconds: 10,
      });

      expect(judged.hedges.breakdown).toEqual([{ phrase: "i think", count: 1 }]);
      expect(judged.fillers.breakdown).toEqual([{ word: "you know", count: 1 }]);
      expect(judged.coachInsights?.shorterWays).toEqual([
        { original: "I think e.g. foo/bar you know", shorter: "Use foo/bar.", savedWords: 5 },
      ]);
    });
  });

  describe("follow-up questions", () => {
    it("enforces CUSTOM_TOPIC_LENGTH bounds so every kept question can be practised", () => {
      const longQuestion = `How did you measure the long-term impact of ${"that architectural decision ".repeat(20)}?`;
      expect(longQuestion.length).toBeGreaterThan(CUSTOM_TOPIC_LENGTH.max);

      const { judged } = score(
        judgementFixture({
          followUpQuestions: [
            "  ",
            "Hi",
            "What trade-offs did you reject during the rollout?",
            longQuestion,
            "What trade-offs did you reject during the rollout?",
            "How would you handle the same incident at ten times the scale?",
          ],
        }),
      );

      expect(judged.followUpQuestions).toHaveLength(3);
      expect(judged.followUpQuestions?.[0]).toBe("What trade-offs did you reject during the rollout?");
      expect(judged.followUpQuestions?.[1]?.length).toBeLessThanOrEqual(CUSTOM_TOPIC_LENGTH.max);
      expect(judged.followUpQuestions?.[2]).toBe("How would you handle the same incident at ten times the scale?");
      for (const question of judged.followUpQuestions ?? []) {
        expect(customTopicText.safeParse(question).success).toBe(true);
      }
    });
  });
});
