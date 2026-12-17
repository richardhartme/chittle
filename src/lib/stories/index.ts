import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { stories, type Story } from "@/db/schema";

import { storyInputSchema, type StoryInput } from "./constants";

export * from "./constants";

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
