import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { stories, type Story, type TargetRole } from "@/db/schema";
import { listTargetRoles } from "@/lib/roles";

import { storyInputSchema, type StoryInput } from "./constants";
import { buildCompetencyCoverage, type CompetencyCoverageMatrix } from "./coverage";

export * from "./constants";
export * from "./coverage";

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

export type StoryBankCoverage = {
  stories: Story[];
  targetRoles: TargetRole[];
  selectedRole: TargetRole | null;
  matrix: CompetencyCoverageMatrix;
};

/**
 * Loads the speaker's Stories and Target Roles and computes the deterministic Competency Coverage
 * Matrix for the selected Target Role (or all 10 core competencies when none is selected).
 * Another user's Target Role ID or an invalid UUID is treated as unselected.
 */
export async function getStoryBankCoverage(userId: string, targetRoleId?: string | null): Promise<StoryBankCoverage> {
  const [userStories, userRoles] = await Promise.all([listStories(userId), listTargetRoles(userId)]);
  const selectedRole =
    targetRoleId && z.uuid().safeParse(targetRoleId).success
      ? (userRoles.find((role) => role.id === targetRoleId) ?? null)
      : null;

  const matrix = buildCompetencyCoverage(userStories, selectedRole ? selectedRole.roleBrief : undefined);
  return {
    stories: userStories,
    targetRoles: userRoles,
    selectedRole,
    matrix,
  };
}
