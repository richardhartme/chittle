import { COMPETENCIES, COMPETENCY_BY_ID, type Competency, type CompetencyId, isCompetencyId } from "@/lib/competencies";
import type { RoleBrief } from "@/lib/roles/types";

import type { StoryReadiness } from "./constants";

export type CoverageStory = {
  id: string;
  title: string;
  competencies: readonly string[];
  readiness: StoryReadiness;
  takeCount?: number;
  bestScore?: number | null;
};

type CoverageRow = {
  competency: Competency;
  barNote: string | null;
  stories: CoverageStory[];
  isGap: boolean;
};

export type CompetencyCoverageMatrix = {
  rows: CoverageRow[];
  coveredCount: number;
  gapCount: number;
  totalCount: number;
  hasRoleBrief: boolean;
};

/**
 * Deterministic Competency Coverage Matrix projection against the shared competency taxonomy.
 *
 * - Pass `roleBrief === undefined` to inspect coverage across all 10 core competencies.
 * - Pass a Target Role's `RoleBrief` to inspect coverage for that role's required competencies and bar notes.
 * - Pass `roleBrief === null` when a selected Target Role has no Role Brief yet.
 */
export function buildCompetencyCoverage(
  stories: readonly CoverageStory[],
  roleBrief?: RoleBrief | null,
): CompetencyCoverageMatrix {
  const byCompetency = new Map<CompetencyId, CoverageStory[]>();
  for (const story of stories) {
    const seen = new Set<CompetencyId>();
    for (const rawId of story.competencies) {
      if (!isCompetencyId(rawId) || seen.has(rawId)) continue;
      seen.add(rawId);
      const list = byCompetency.get(rawId);
      if (list) list.push(story);
      else byCompetency.set(rawId, [story]);
    }
  }

  let rows: CoverageRow[];
  let hasRoleBrief = false;

  if (roleBrief === undefined) {
    rows = COMPETENCIES.map((competency) => {
      const matched = byCompetency.get(competency.id) ?? [];
      return {
        competency,
        barNote: null,
        stories: matched,
        isGap: matched.length === 0,
      };
    });
  } else if (roleBrief === null || roleBrief.competencies.length === 0) {
    rows = [];
  } else {
    rows = [];
    const seen = new Set<CompetencyId>();
    for (const entry of roleBrief.competencies) {
      if (!isCompetencyId(entry.competencyId) || seen.has(entry.competencyId)) continue;
      seen.add(entry.competencyId);
      const competency = COMPETENCY_BY_ID[entry.competencyId];
      const matched = byCompetency.get(competency.id) ?? [];
      rows.push({
        competency,
        barNote: entry.barNote,
        stories: matched,
        isGap: matched.length === 0,
      });
    }
    hasRoleBrief = rows.length > 0;
  }

  const gapCount = rows.filter((row) => row.isGap).length;
  return {
    rows,
    coveredCount: rows.length - gapCount,
    gapCount,
    totalCount: rows.length,
    hasRoleBrief,
  };
}

/** Link to create a new Story pre-tagged with `competencyId`. */
export function addStoryForCompetencyHref(competencyId: CompetencyId): string {
  const params = new URLSearchParams({ competency: competencyId });
  return `/stories/new?${params}`;
}

/** Link to practise a question, with the Target Role pre-selected when provided. */
export function practiseGapHref(targetRoleId?: string | null): string {
  if (!targetRoleId) return "/practice";
  const params = new URLSearchParams({ role: targetRoleId });
  return `/practice?${params}`;
}
