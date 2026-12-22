import { describe, expect, it } from "vitest";

import { COMPETENCIES } from "@/lib/competencies";
import type { RoleBrief } from "@/lib/roles/types";

import { addStoryForCompetencyHref, buildCompetencyCoverage, type CoverageStory, practiseGapHref } from "./coverage";

function makeStory(overrides: Partial<CoverageStory> & { id: string; title: string }): CoverageStory {
  return {
    competencies: [],
    readiness: "draft",
    ...overrides,
  };
}

describe("buildCompetencyCoverage", () => {
  it("projects all 10 core competencies when no Role Brief is provided", () => {
    const stories: CoverageStory[] = [
      makeStory({
        id: "s1",
        title: "Migrating billing without downtime",
        competencies: ["ownership", "execution"],
        readiness: "ready",
        takeCount: 3,
        bestScore: 840,
      }),
      makeStory({
        id: "s2",
        title: "Resolving API design disagreement",
        competencies: ["conflict", "ownership"],
        readiness: "practising",
      }),
    ];

    const matrix = buildCompetencyCoverage(stories);

    expect(matrix.hasRoleBrief).toBe(false);
    expect(matrix.totalCount).toBe(COMPETENCIES.length);
    expect(matrix.rows.map((row) => row.competency.id)).toEqual(COMPETENCIES.map((c) => c.id));
    expect(matrix.coveredCount).toBe(3);
    expect(matrix.gapCount).toBe(7);

    const ownership = matrix.rows.find((r) => r.competency.id === "ownership");
    expect(ownership).toMatchObject({
      barNote: null,
      isGap: false,
    });
    expect(ownership?.stories.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(ownership?.stories[0]).toMatchObject({ takeCount: 3, bestScore: 840 });

    const failure = matrix.rows.find((r) => r.competency.id === "failure");
    expect(failure).toMatchObject({
      barNote: null,
      stories: [],
      isGap: true,
    });
  });

  it("projects only the Role Brief competencies in order with bar notes and zero-story gap flags", () => {
    const brief: RoleBrief = {
      seniorityLevel: "Staff",
      summary: "Cross-org technical leadership role.",
      competencies: [
        { competencyId: "ambiguity", barNote: "Sets direction across ambiguous multi-quarter problems." },
        { competencyId: "leadership", barNote: "Influences engineering strategy without formal authority." },
        { competencyId: "conflict", barNote: "Resolves cross-team architecture disagreements cleanly." },
        { competencyId: "impact", barNote: "Delivers measurable business outcomes at org scale." },
      ],
    };

    const stories: CoverageStory[] = [
      makeStory({
        id: "s1",
        title: "Shaping the platform roadmap",
        competencies: ["ambiguity", "impact", "ownership"],
        readiness: "ready",
      }),
      makeStory({
        id: "s2",
        title: "Mentoring new tech leads",
        competencies: ["growth"],
        readiness: "draft",
      }),
    ];

    const matrix = buildCompetencyCoverage(stories, brief);

    expect(matrix.hasRoleBrief).toBe(true);
    expect(matrix.totalCount).toBe(4);
    expect(matrix.coveredCount).toBe(2);
    expect(matrix.gapCount).toBe(2);
    expect(matrix.rows.map((row) => row.competency.id)).toEqual(["ambiguity", "leadership", "conflict", "impact"]);

    expect(matrix.rows[0]).toMatchObject({
      competency: { id: "ambiguity", label: "Ambiguity & Trade-offs" },
      barNote: "Sets direction across ambiguous multi-quarter problems.",
      isGap: false,
    });
    expect(matrix.rows[0].stories.map((s) => s.id)).toEqual(["s1"]);

    expect(matrix.rows[1]).toMatchObject({
      competency: { id: "leadership", label: "Leadership & Influence" },
      barNote: "Influences engineering strategy without formal authority.",
      stories: [],
      isGap: true,
    });

    expect(matrix.rows[2]).toMatchObject({
      competency: { id: "conflict", label: "Conflict & Disagreement" },
      barNote: "Resolves cross-team architecture disagreements cleanly.",
      stories: [],
      isGap: true,
    });

    expect(matrix.rows[3]).toMatchObject({
      competency: { id: "impact", label: "User & Business Impact" },
      barNote: "Delivers measurable business outcomes at org scale.",
      isGap: false,
    });
    expect(matrix.rows[3].stories.map((s) => s.id)).toEqual(["s1"]);
  });

  it("handles a selected Target Role whose Role Brief is null without falling back to all 10 competencies", () => {
    const stories: CoverageStory[] = [
      makeStory({ id: "s1", title: "Owned outage response", competencies: ["ownership"], readiness: "ready" }),
    ];

    const matrix = buildCompetencyCoverage(stories, null);

    expect(matrix).toEqual({
      rows: [],
      coveredCount: 0,
      gapCount: 0,
      totalCount: 0,
      hasRoleBrief: false,
    });
  });

  it("deduplicates repeated competency tags on a story and ignores untagged stories", () => {
    const stories: CoverageStory[] = [
      makeStory({
        id: "s1",
        title: "Duplicate tag story",
        competencies: ["ownership", "ownership"],
        readiness: "practising",
      }),
      makeStory({
        id: "s2",
        title: "Untagged story",
        competencies: [],
        readiness: "draft",
      }),
    ];

    const matrix = buildCompetencyCoverage(stories);
    const ownership = matrix.rows.find((r) => r.competency.id === "ownership");
    expect(ownership?.stories.map((s) => s.id)).toEqual(["s1"]);
    expect(matrix.coveredCount).toBe(1);
    expect(matrix.gapCount).toBe(9);
  });

  it("deduplicates repeated competencyId entries in a Role Brief", () => {
    const brief: RoleBrief = {
      seniorityLevel: "Staff",
      competencies: [
        { competencyId: "ownership", barNote: "First ownership bar note." },
        { competencyId: "conflict", barNote: "Conflict bar note." },
        { competencyId: "ownership", barNote: "Duplicate ownership bar note." },
      ],
    };
    const stories: CoverageStory[] = [
      makeStory({ id: "s1", title: "Owned outage", competencies: ["ownership"], readiness: "ready" }),
    ];

    const matrix = buildCompetencyCoverage(stories, brief);

    expect(matrix.hasRoleBrief).toBe(true);
    expect(matrix.totalCount).toBe(2);
    expect(matrix.coveredCount).toBe(1);
    expect(matrix.gapCount).toBe(1);
    expect(matrix.rows.map((r) => ({ id: r.competency.id, barNote: r.barNote }))).toEqual([
      { id: "ownership", barNote: "First ownership bar note." },
      { id: "conflict", barNote: "Conflict bar note." },
    ]);
  });

  it("treats a Role Brief with only invalid competency IDs as having no usable Role Brief", () => {
    const brief = {
      seniorityLevel: "Staff",
      competencies: [
        { competencyId: "not_a_real_competency", barNote: "Ignored" },
        { competencyId: "also_unknown", barNote: "Ignored" },
      ],
    } as unknown as RoleBrief;
    const stories: CoverageStory[] = [
      makeStory({ id: "s1", title: "Owned outage", competencies: ["ownership"], readiness: "ready" }),
    ];

    const matrix = buildCompetencyCoverage(stories, brief);

    expect(matrix).toEqual({
      rows: [],
      coveredCount: 0,
      gapCount: 0,
      totalCount: 0,
      hasRoleBrief: false,
    });
  });
});

describe("coverage action hrefs", () => {
  it("builds a story creation link pre-tagged with the competency", () => {
    expect(addStoryForCompetencyHref("technical_depth")).toBe("/stories/new?competency=technical_depth");
  });

  it("builds a practice link with the Target Role selected when provided", () => {
    expect(practiseGapHref("11111111-1111-4111-8111-111111111111")).toBe(
      "/practice?role=11111111-1111-4111-8111-111111111111",
    );
    expect(practiseGapHref(null)).toBe("/practice");
    expect(practiseGapHref(undefined)).toBe("/practice");
  });
});
