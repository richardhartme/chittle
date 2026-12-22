import { desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { assessments, recordings } from "@/db/schema";
import { DIMENSION_KEYS, type DimensionKey } from "@/lib/assessment/dimensions";
import { dimensionScoreColumns, scoredAssessmentOf } from "@/lib/assessment/status";
import { dimensionView, type DashboardFilters, type ScoreColumn } from "@/lib/dashboard-filters";

export {
  dashboardHref,
  dimensionView,
  parseDashboardFilters,
  RANGES,
  type DashboardFilters,
  type DimensionView,
  type Range,
  type ScoreColumn,
} from "@/lib/dashboard-filters";

/** Maximum rows returned when the speaker selects "All practices", keeping dashboard queries and chart rendering bounded. */
export const MAX_ALL_HISTORY = 200;

type ScoreHistory = {
  /** The assessed recordings in range, oldest first. */
  columns: ScoreColumn[];
  /** The mean total out of 1000, or the selected dimension's mean out of its maximum. Null when nothing in range has a score. */
  average: { score: number; max: number } | null;
};

/**
 * The speaker's most recent assessed recordings, as many as the range allows (capped at `MAX_ALL_HISTORY`),
 * with the average score. Recordings that aren't assessed, failed, or were assessed before judging (no total)
 * are left out, and missing dimension scores on older scoring versions are excluded from per-dimension averages.
 */
export async function scoreHistory(userId: string, filters: DashboardFilters): Promise<ScoreHistory> {
  const limit = filters.range === "all" ? MAX_ALL_HISTORY : Number(filters.range);
  const rows = await db
    .select({
      recordingId: recordings.id,
      createdAt: recordings.createdAt,
      total: assessments.totalScore,
      scores: dimensionScoreColumns,
    })
    .from(recordings)
    .innerJoin(assessments, eq(assessments.recordingId, recordings.id))
    .where(scoredAssessmentOf(userId))
    .orderBy(desc(recordings.createdAt), desc(recordings.id))
    .limit(limit);

  const columns: ScoreColumn[] = rows.reverse().map((row) => ({
    recordingId: row.recordingId,
    createdAt: row.createdAt,
    total: row.total ?? 0,
    scores: Object.fromEntries(DIMENSION_KEYS.map((key) => [key, row.scores[key] ?? null])) as Record<
      DimensionKey,
      number | null
    >,
  }));
  if (columns.length === 0) return { columns, average: null };

  const view = dimensionView(filters.dimension);
  const values = columns.map(view.value).filter((value): value is number => value !== null);
  if (values.length === 0) return { columns, average: null };

  return {
    columns,
    average: { score: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length), max: view.max },
  };
}
