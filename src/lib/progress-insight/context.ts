import { desc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { assessments, categories, recordings, topics } from "@/db/schema";
import type { DimensionKey } from "@/lib/assessment/dimensions";
import { dimensionScoreColumns, scoredAssessmentOf } from "@/lib/assessment/status";
import { type CastFocusVote, recentFocusVotes } from "@/lib/focus-votes";
import type { FrameworkId } from "@/lib/frameworks";

/** How many of the speaker's most recent assessments the progress insight looks across. */
const RECENT_ASSESSMENTS = 10;
/** How many of each assessment's areas to improve the progress insight is given. */
const TOP_AREAS = 3;

/** One of the speaker's recent assessments, as the progress insight is given it. */
export type ProgressInsightAssessment = {
  /** When the recording was made. */
  date: Date;
  category: string;
  framework: FrameworkId;
  total: number;
  scores: Record<DimensionKey, number | null>;
  /** The assessment's first (most important) areas to improve. */
  areasToImprove: string[];
};

export type ProgressInsightContext = { assessments: ProgressInsightAssessment[]; focusVotes: CastFocusVote[] };

/**
 * What the progress insight is written from: the speaker's last 10 scored assessments, oldest first so
 * trends read in order, and their recent focus votes, newest first.
 */
export async function progressInsightContext(userId: string): Promise<ProgressInsightContext> {
  const [rows, focusVotes] = await Promise.all([
    db
      .select({
        date: recordings.createdAt,
        category: categories.name,
        framework: categories.framework,
        total: assessments.totalScore,
        scores: dimensionScoreColumns,
        areasToImprove: sql<string[] | null>`${assessments.result}->'judged'->'areasToImprove'`,
      })
      .from(recordings)
      .innerJoin(assessments, eq(assessments.recordingId, recordings.id))
      .innerJoin(topics, eq(topics.id, recordings.topicId))
      .innerJoin(categories, eq(categories.id, topics.categoryId))
      .where(scoredAssessmentOf(userId))
      .orderBy(desc(recordings.createdAt), desc(recordings.id))
      .limit(RECENT_ASSESSMENTS),
    recentFocusVotes(userId),
  ]);

  return {
    assessments: rows.reverse().flatMap(({ areasToImprove, total, ...row }) =>
      total === null
        ? []
        : [
            {
              ...row,
              total,
              areasToImprove: Array.isArray(areasToImprove) ? areasToImprove.slice(0, TOP_AREAS) : [],
            },
          ],
    ),
    focusVotes,
  };
}
