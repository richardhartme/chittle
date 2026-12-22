import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { assessments, recordings, stories, targetRoles, topics, transcripts, type Story } from "@/db/schema";

import { storyInputSchema, type StoryInput } from "./constants";
import { buildStoryDraftFromRecording, type IdealVersionStep } from "./draft";

export { buildStoryDraftFromRecording } from "./draft";

type PrepareStoryDraftResult = { ok: true; draft: StoryInput } | { ok: false; reason: "not_found" | "already_linked" };

/**
 * Loads an owned unlinked recording and prepares a pre-filled Story draft from its assessment's
 * ideal version (or transcript fallback). Strictly scoped to `userId`.
 */
export async function prepareStoryDraft(userId: string, recordingId: string): Promise<PrepareStoryDraftResult> {
  if (!z.uuid().safeParse(recordingId).success) return { ok: false, reason: "not_found" };

  const [row] = await db
    .select({
      storyId: recordings.storyId,
      topic: topics.text,
      transcript: transcripts.text,
      idealVersion: sql<IdealVersionStep[] | null>`${assessments.result}->'judged'->'coachInsights'->'idealVersion'`,
      roleBrief: targetRoles.roleBrief,
    })
    .from(recordings)
    .innerJoin(topics, eq(topics.id, recordings.topicId))
    .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
    .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
    .leftJoin(targetRoles, and(eq(targetRoles.id, recordings.targetRoleId), eq(targetRoles.userId, userId)))
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));

  if (!row) return { ok: false, reason: "not_found" };
  if (row.storyId !== null) return { ok: false, reason: "already_linked" };

  const idealVersion = Array.isArray(row.idealVersion) ? row.idealVersion : null;
  const targetRoleCompetencies = row.roleBrief?.competencies.map((c) => c.competencyId) ?? [];

  return {
    ok: true,
    draft: buildStoryDraftFromRecording({
      topic: row.topic,
      idealVersion,
      transcript: row.transcript ?? null,
      targetRoleCompetencies,
    }),
  };
}

type PromoteRecordingResult = { ok: true; story: Story } | { ok: false; reason: "not_found" | "already_linked" };

/**
 * Atomically creates a new Story owned by `userId` and links an unlinked owned recording to it.
 * Locks the recording row `FOR UPDATE` so concurrent promotions or deletions serialise cleanly
 * without leaving orphan Stories or misreporting a deleted recording as already linked.
 */
export async function promoteRecordingToStory(
  userId: string,
  recordingId: string,
  input: StoryInput,
): Promise<PromoteRecordingResult> {
  if (!z.uuid().safeParse(recordingId).success) return { ok: false, reason: "not_found" };

  const parsed = storyInputSchema.parse(input);

  return db.transaction(async (tx) => {
    const [recording] = await tx
      .select({ id: recordings.id, storyId: recordings.storyId })
      .from(recordings)
      .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)))
      .for("update");

    if (!recording) return { ok: false, reason: "not_found" } as const;
    if (recording.storyId !== null) return { ok: false, reason: "already_linked" } as const;

    const [story] = await tx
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

    await tx.update(recordings).set({ storyId: story.id }).where(eq(recordings.id, recording.id));

    return { ok: true, story } as const;
  });
}
