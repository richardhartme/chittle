import { describe, expect, it } from "vitest";

import { COMPETENCIES, COMPETENCY_BY_ID, COMPETENCY_IDS, competencyIdSchema, isCompetencyId } from "./competencies";

describe("shared competency taxonomy", () => {
  it("defines the 10 canonical interview competencies with stable IDs, labels and descriptions", () => {
    expect(COMPETENCY_IDS).toEqual([
      "ownership",
      "conflict",
      "failure",
      "leadership",
      "ambiguity",
      "technical_depth",
      "execution",
      "collaboration",
      "impact",
      "growth",
    ]);

    expect(COMPETENCIES.map((c) => [c.id, c.label])).toEqual([
      ["ownership", "Ownership & Accountability"],
      ["conflict", "Conflict & Disagreement"],
      ["failure", "Failure & Learning"],
      ["leadership", "Leadership & Influence"],
      ["ambiguity", "Ambiguity & Trade-offs"],
      ["technical_depth", "Technical / Domain Depth"],
      ["execution", "Execution under Pressure"],
      ["collaboration", "Cross-team Collaboration"],
      ["impact", "User & Business Impact"],
      ["growth", "Growth, Feedback & Mentoring"],
    ]);

    for (const competency of COMPETENCIES) {
      expect(competency.description.trim().length).toBeGreaterThan(10);
      expect(COMPETENCY_BY_ID[competency.id]).toEqual(competency);
    }
  });

  it("validates competency IDs with both type guard and Zod schema", () => {
    for (const id of COMPETENCY_IDS) {
      expect(isCompetencyId(id)).toBe(true);
      expect(competencyIdSchema.safeParse(id).success).toBe(true);
    }

    expect(isCompetencyId("unknown")).toBe(false);
    expect(isCompetencyId("")).toBe(false);
    expect(competencyIdSchema.safeParse("unknown").success).toBe(false);
  });
});
