import { describe, expect, it } from "vitest";

import { BAR_SIGNAL_IDS, BAR_SIGNALS } from "./bar-signal";
import { DIMENSION_GROUPS, DIMENSION_KEYS, DIMENSIONS, MAX_TOTAL } from "./dimensions";
import { SCORING_VERSION } from "./version";

describe("assessment rubric", () => {
  it("defines all seven dimensions in display order summing to exactly 1000", () => {
    expect(DIMENSION_KEYS).toEqual([
      "substance",
      "structure",
      "conciseness",
      "confidence",
      "pronunciation",
      "fillerRate",
      "pace",
    ]);
    expect(MAX_TOTAL).toBe(1000);
  });

  it("matches every dimension maximum to the sum of its sub-score maximums", () => {
    for (const key of DIMENSION_KEYS) {
      const dimension = DIMENSIONS[key];
      const subScoreSum = Object.values(dimension.subScores).reduce((sum, sub) => sum + sub.max, 0);
      expect(subScoreSum, `${key} sub-scores`).toBe(dimension.max);
    }
  });

  it("splits 650 points under What you said and 350 points under How you said it", () => {
    const groupTotals = DIMENSION_GROUPS.map(({ title, keys }) => ({
      title,
      keys,
      max: keys.reduce((sum, key) => sum + DIMENSIONS[key].max, 0),
    }));

    expect(groupTotals).toEqual([
      { title: "What you said", keys: ["substance", "structure", "conciseness", "confidence"], max: 650 },
      { title: "How you said it", keys: ["pronunciation", "fillerRate", "pace"], max: 350 },
    ]);
  });

  it("uses the exact rebalanced maximums for Substance & Role Fit and all other dimensions", () => {
    expect(DIMENSIONS.substance.max).toBe(200);
    expect(DIMENSIONS.substance.subScores.specificityAndOwnership.max).toBe(70);
    expect(DIMENSIONS.substance.subScores.measurableImpact.max).toBe(65);
    expect(DIMENSIONS.substance.subScores.roleAndQuestionFit.max).toBe(65);

    expect(DIMENSIONS.structure.max).toBe(200);
    expect(Object.values(DIMENSIONS.structure.subScores).map((s) => s.max)).toEqual([40, 40, 40, 40, 40]);

    expect(DIMENSIONS.conciseness.max).toBe(150);
    expect(Object.values(DIMENSIONS.conciseness.subScores).map((s) => s.max)).toEqual([50, 50, 50]);

    expect(DIMENSIONS.confidence.max).toBe(100);
    expect(Object.values(DIMENSIONS.confidence.subScores).map((s) => s.max)).toEqual([50, 50]);

    expect(DIMENSIONS.pronunciation.max).toBe(125);
    expect(DIMENSIONS.fillerRate.max).toBe(125);
    expect(DIMENSIONS.pace.max).toBe(100);
  });

  it("bumps the scoring version to 5", () => {
    expect(SCORING_VERSION).toBe(5);
  });

  it("defines all three Interviewer Bar Signal levels with display labels", () => {
    expect(BAR_SIGNAL_IDS).toEqual(["exceeds_bar", "meets_bar", "below_bar"]);
    expect(BAR_SIGNALS.exceeds_bar.label).toBe("Exceeds bar");
    expect(BAR_SIGNALS.meets_bar.label).toBe("Meets bar");
    expect(BAR_SIGNALS.below_bar.label).toBe("Below bar");
  });
});
