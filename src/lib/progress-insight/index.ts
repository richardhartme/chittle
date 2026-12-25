import { count, eq, lt } from "drizzle-orm";

import { db } from "@/db";
import { assessments, progressInsights, recordings } from "@/db/schema";
import { scoredAssessmentOf } from "@/lib/assessment/status";
import type { LlmCredentials } from "@/lib/llm";
import { redactForLogs } from "@/lib/logging";

import { progressInsightContext } from "./context";
import { generateProgressInsight } from "./generate";

/** How many scored assessments a speaker needs before there's any progress to see. */
export const MIN_ASSESSMENTS = 2;

/**
 * Regenerates the speaker's progress insight from their recent assessments, with their active AI
 * provider key. Run after an assessment is stored. Captures a snapshot timestamp before loading
 * context or calling the model so an older slow refresh finishing out of order never overwrites a
 * newer stored insight. Never throws: a failure is logged and the previous insight stays.
 */
export async function refreshProgressInsight(userId: string, llm: LlmCredentials): Promise<void> {
  try {
    const startedAt = new Date();
    const context = await progressInsightContext(userId);
    if (context.assessments.length < MIN_ASSESSMENTS) return;
    const text = await generateProgressInsight(context, llm);
    await db
      .insert(progressInsights)
      .values({ userId, text, generatedAt: startedAt })
      .onConflictDoUpdate({
        target: progressInsights.userId,
        set: { text, generatedAt: startedAt },
        setWhere: lt(progressInsights.generatedAt, startedAt),
      });
  } catch (err) {
    console.error(`Progress insight for user ${userId} failed:`, redactForLogs(err, [llm.key]));
  }
}

type ProgressInsightState = {
  /** How many scored assessments the speaker has. */
  assessed: number;
  insight: { text: string; generatedAt: Date } | null;
};

/** The speaker's stored progress insight, and whether they've practised enough to have one. */
export async function progressInsightState(userId: string): Promise<ProgressInsightState> {
  const [[{ assessed }], [insight]] = await Promise.all([
    db
      .select({ assessed: count() })
      .from(recordings)
      .innerJoin(assessments, eq(assessments.recordingId, recordings.id))
      .where(scoredAssessmentOf(userId)),
    db
      .select({ text: progressInsights.text, generatedAt: progressInsights.generatedAt })
      .from(progressInsights)
      .where(eq(progressInsights.userId, userId)),
  ]);
  return { assessed, insight: insight ?? null };
}
