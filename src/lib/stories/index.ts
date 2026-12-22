import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  assessments,
  categories,
  recordings,
  stories,
  topics,
  type Story,
  type TargetRole,
  type Topic,
} from "@/db/schema";
import { assessmentStateColumns, toAssessmentState, type AssessmentState } from "@/lib/assessment/status";
import { listTargetRoles } from "@/lib/roles";

import { freeRehearsalTopicText, storyInputSchema, type StoryInput } from "./constants";
import { buildCompetencyCoverage, type CompetencyCoverageMatrix } from "./coverage";

export * from "./constants";
export * from "./coverage";
export * from "./promote";

/** Lists all Stories owned by a speaker, most recently updated first. */
export async function listStories(userId: string): Promise<Story[]> {
  return db
    .select()
    .from(stories)
    .where(eq(stories.userId, userId))
    .orderBy(desc(stories.updatedAt), desc(stories.createdAt));
}

/** Returns a single Story owned by the speaker, or null if missing, invalid ID, or owned by another user. */
export async function getStory(userId: string, storyId: string): Promise<Story | null> {
  if (!z.uuid().safeParse(storyId).success) return null;

  const [story] = await db
    .select()
    .from(stories)
    .where(and(eq(stories.id, storyId), eq(stories.userId, userId)));
  return story ?? null;
}

/** Creates a new private Story in the speaker's Story Bank. */
export async function createStory(userId: string, input: StoryInput): Promise<Story> {
  const parsed = storyInputSchema.parse(input);
  const [story] = await db
    .insert(stories)
    .values({
      userId,
      title: parsed.title,
      situation: parsed.situation,
      task: parsed.task,
      action: parsed.action,
      result: parsed.result,
      competencies: parsed.competencies,
      readiness: parsed.readiness,
    })
    .returning();
  return story;
}

/** Updates a speaker's Story, or returns null if missing, invalid ID, or owned by another user. */
export async function updateStory(userId: string, storyId: string, input: StoryInput): Promise<Story | null> {
  if (!z.uuid().safeParse(storyId).success) return null;

  const parsed = storyInputSchema.parse(input);
  const [story] = await db
    .update(stories)
    .set({
      title: parsed.title,
      situation: parsed.situation,
      task: parsed.task,
      action: parsed.action,
      result: parsed.result,
      competencies: parsed.competencies,
      readiness: parsed.readiness,
      updatedAt: new Date(),
    })
    .where(and(eq(stories.id, storyId), eq(stories.userId, userId)))
    .returning();
  return story ?? null;
}

/** Deletes a speaker's Story. Returns true if deleted, false if missing, invalid ID, or owned by another user. */
export async function deleteStory(userId: string, storyId: string): Promise<boolean> {
  if (!z.uuid().safeParse(storyId).success) return false;

  const deleted = await db
    .delete(stories)
    .where(and(eq(stories.id, storyId), eq(stories.userId, userId)))
    .returning({ id: stories.id });
  return deleted.length > 0;
}

/**
 * Finds or creates a private custom topic in the Behavioural (STAR) category structurally linked
 * to a Story via `topics.story_id`. Reusing the same topic keeps retake comparisons connected even
 * after renaming the Story, and avoids collisions or races across concurrent clicks.
 */
export async function findOrCreateRehearsalTopic(
  userId: string,
  story: Pick<Story, "id" | "title">,
): Promise<Topic | null> {
  const [behavioural] = await db.select().from(categories).where(eq(categories.slug, "behavioural"));
  const category = behavioural ?? (await db.select().from(categories).orderBy(asc(categories.name)).limit(1))[0];
  if (!category) return null;

  const text = freeRehearsalTopicText(story.title);
  const [inserted] = await db
    .insert(topics)
    .values({ categoryId: category.id, text, source: "custom", userId, storyId: story.id })
    .onConflictDoNothing({
      target: [topics.userId, topics.storyId],
      where: sql`${topics.storyId} is not null`,
    })
    .returning();
  if (inserted) return inserted;

  const [existing] = await db
    .select()
    .from(topics)
    .where(and(eq(topics.userId, userId), eq(topics.storyId, story.id)))
    .limit(1);
  if (!existing) return null;
  if (existing.text === text) return existing;

  const [updated] = await db.update(topics).set({ text }).where(eq(topics.id, existing.id)).returning();
  return updated ?? existing;
}

type StoryTake = {
  id: string;
  createdAt: Date;
  durationSeconds: number;
  mimeType: string;
  topicId: string;
  topicText: string;
  categoryName: string;
  angleLabel: string;
  isFreeRehearsal: boolean;
  assessmentStatus: AssessmentState["status"];
  totalScore: number | null;
};

type StoryScorePoint = {
  recordingId: string;
  score: number;
  createdAt: Date;
};

type StoryTakeHistory = {
  takes: StoryTake[];
  takeCount: number;
  scoredCount: number;
  bestScore: number | null;
  latestScore: number | null;
  /** Scored takes in chronological order (oldest first) for tracking progress over time. */
  scoreProgression: StoryScorePoint[];
};

function emptyTakeHistory(): StoryTakeHistory {
  return {
    takes: [],
    takeCount: 0,
    scoredCount: 0,
    bestScore: null,
    latestScore: null,
    scoreProgression: [],
  };
}

/**
 * Lists all recordings linked to a speaker's Story, newest first, labelled by question/angle (or
 * "Free rehearsal"), along with best score and chronological score progression. Strictly scoped to
 * `userId`.
 */
export async function getStoryTakeHistory(userId: string, storyId: string): Promise<StoryTakeHistory> {
  if (!z.uuid().safeParse(storyId).success) return emptyTakeHistory();

  const rows = await db
    .select({
      id: recordings.id,
      createdAt: recordings.createdAt,
      durationSeconds: recordings.durationSeconds,
      mimeType: recordings.mimeType,
      topicId: recordings.topicId,
      topicText: topics.text,
      topicStoryId: topics.storyId,
      categoryName: categories.name,
      assessment: assessmentStateColumns,
      totalScore: assessments.totalScore,
    })
    .from(recordings)
    .innerJoin(topics, eq(topics.id, recordings.topicId))
    .innerJoin(categories, eq(categories.id, topics.categoryId))
    .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
    .where(and(eq(recordings.userId, userId), eq(recordings.storyId, storyId)))
    .orderBy(desc(recordings.createdAt));

  if (rows.length === 0) return emptyTakeHistory();

  const takes: StoryTake[] = rows.map((row) => {
    const assessmentStatus = toAssessmentState(row.assessment).status;
    const freeRehearsal = row.topicStoryId === storyId;
    return {
      id: row.id,
      createdAt: row.createdAt,
      durationSeconds: row.durationSeconds,
      mimeType: row.mimeType,
      topicId: row.topicId,
      topicText: row.topicText,
      categoryName: row.categoryName,
      angleLabel: freeRehearsal ? "Free rehearsal" : row.topicText,
      isFreeRehearsal: freeRehearsal,
      assessmentStatus,
      totalScore: assessmentStatus === "done" ? row.totalScore : null,
    };
  });

  const scoredNewestFirst = takes.filter(
    (take): take is StoryTake & { totalScore: number } => take.totalScore !== null,
  );
  const scoreProgression: StoryScorePoint[] = [...scoredNewestFirst]
    .reverse()
    .map((take) => ({ recordingId: take.id, score: take.totalScore, createdAt: take.createdAt }));
  const bestScore = scoredNewestFirst.length > 0 ? Math.max(...scoredNewestFirst.map((take) => take.totalScore)) : null;
  const latestScore = scoredNewestFirst[0]?.totalScore ?? null;

  return {
    takes,
    takeCount: takes.length,
    scoredCount: scoredNewestFirst.length,
    bestScore,
    latestScore,
    scoreProgression,
  };
}

type StoryWithStats = Story & {
  takeCount: number;
  bestScore: number | null;
};

type StoryBankCoverage = {
  stories: StoryWithStats[];
  targetRoles: TargetRole[];
  selectedRole: TargetRole | null;
  matrix: CompetencyCoverageMatrix;
};

/**
 * Loads the speaker's Stories (with linked take counts and best scores) and Target Roles and
 * computes the deterministic Competency Coverage Matrix for the selected Target Role (or all 10
 * core competencies when none is selected). Another user's Target Role ID or an invalid UUID is
 * treated as unselected.
 */
export async function getStoryBankCoverage(userId: string, targetRoleId?: string | null): Promise<StoryBankCoverage> {
  const [userStories, userRoles, statsRows] = await Promise.all([
    listStories(userId),
    listTargetRoles(userId),
    db
      .select({
        storyId: recordings.storyId,
        takeCount: sql<number>`count(*)::int`,
        bestScore: sql<
          number | null
        >`max(case when ${assessments.status} = 'done' then ${assessments.totalScore} end)::int`,
      })
      .from(recordings)
      .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
      .where(and(eq(recordings.userId, userId), isNotNull(recordings.storyId)))
      .groupBy(recordings.storyId),
  ]);

  const statsByStory = new Map(
    statsRows
      .filter((row): row is { storyId: string; takeCount: number; bestScore: number | null } => row.storyId !== null)
      .map((row) => [row.storyId, { takeCount: row.takeCount, bestScore: row.bestScore }]),
  );

  const storiesWithStats: StoryWithStats[] = userStories.map((story) => {
    const stats = statsByStory.get(story.id);
    return {
      ...story,
      takeCount: stats?.takeCount ?? 0,
      bestScore: stats?.bestScore ?? null,
    };
  });

  const selectedRole =
    targetRoleId && z.uuid().safeParse(targetRoleId).success
      ? (userRoles.find((role) => role.id === targetRoleId) ?? null)
      : null;

  const matrix = buildCompetencyCoverage(storiesWithStats, selectedRole ? selectedRole.roleBrief : undefined);
  return {
    stories: storiesWithStats,
    targetRoles: userRoles,
    selectedRole,
    matrix,
  };
}
