import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { assessments, categories, recordings, topics, type Topic } from "@/db/schema";
import { startAssessment } from "@/lib/assessment";
import { assessmentStateColumns, toAssessmentState, type AssessmentState } from "@/lib/assessment/status";
import { isUuid } from "@/lib/forms";
import { customTopicText, practiceAgainHref } from "@/lib/practice";
import { getStorage } from "@/lib/storage";
import { createCustomTopic } from "@/lib/topics/next-topic";

export type OwnedRecording = {
  id: string;
  userId: string;
  topicId: string;
  storyId: string | null;
  targetRoleId: string | null;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
};

export type CreateRecordingRecordInput = OwnedRecording;

export type OwnedRecordingFile = Pick<OwnedRecording, "storageKey" | "mimeType" | "sizeBytes">;

/** Loads a speaker-owned recording, or null if missing, invalid ID, or owned by another speaker. */
export async function getOwnedRecording(userId: string, recordingId: string): Promise<OwnedRecording | null> {
  if (!isUuid(recordingId)) return null;

  const [recording] = await db
    .select({
      id: recordings.id,
      userId: recordings.userId,
      topicId: recordings.topicId,
      storyId: recordings.storyId,
      targetRoleId: recordings.targetRoleId,
      storageKey: recordings.storageKey,
      mimeType: recordings.mimeType,
      sizeBytes: recordings.sizeBytes,
      durationSeconds: recordings.durationSeconds,
    })
    .from(recordings)
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));
  return recording ?? null;
}

/** Loads only the file metadata needed to stream a speaker-owned recording, or null if not found/not owned. */
export async function getOwnedRecordingFile(userId: string, recordingId: string): Promise<OwnedRecordingFile | null> {
  if (!isUuid(recordingId)) return null;

  const [recording] = await db
    .select({
      storageKey: recordings.storageKey,
      mimeType: recordings.mimeType,
      sizeBytes: recordings.sizeBytes,
    })
    .from(recordings)
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));
  return recording ?? null;
}

/** Projects the assessment status of a speaker-owned recording, or null if not found/not owned. */
export async function getRecordingAssessmentState(
  userId: string,
  recordingId: string,
): Promise<AssessmentState | null> {
  if (!isUuid(recordingId)) return null;

  const [row] = await db
    .select(assessmentStateColumns)
    .from(recordings)
    .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));
  return row ? toAssessmentState(row) : null;
}

/** Persists a newly uploaded recording row. */
export async function createRecordingRecord(input: CreateRecordingRecordInput): Promise<void> {
  await db.insert(recordings).values(input);
}

/**
 * Deletes a speaker-owned recording's stored media file first (leaving the row retryable on storage
 * failure), then deletes the DB row scoped to both `id` and `userId` as defence-in-depth.
 */
export async function deleteOwnedRecording(userId: string, recordingId: string): Promise<boolean> {
  if (!isUuid(recordingId)) return false;

  const [recording] = await db
    .select({ id: recordings.id, storageKey: recordings.storageKey })
    .from(recordings)
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));
  if (!recording) return false;

  await getStorage().delete(recording.storageKey);
  await db.delete(recordings).where(and(eq(recordings.id, recording.id), eq(recordings.userId, userId)));
  return true;
}

/** Starts or retries assessment for a speaker-owned recording, or returns null if not found/not owned. */
export async function triggerRecordingAssessment(
  userId: string,
  recordingId: string,
): Promise<Awaited<ReturnType<typeof startAssessment>> | null> {
  if (!isUuid(recordingId)) return null;

  const [recording] = await db
    .select({ id: recordings.id, userId: recordings.userId })
    .from(recordings)
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));
  if (!recording) return null;

  return startAssessment(recording);
}

/**
 * Saves one of a speaker-owned recording's likely follow-up questions as a private custom topic in
 * the same category and returns the topic alongside the pre-filled practice href.
 */
export async function createFollowUpTopicFromRecording(
  userId: string,
  recordingId: string,
  question: string,
): Promise<{ topic: Topic; practiceHref: string } | null> {
  if (!isUuid(recordingId)) return null;
  const parsedQuestion = customTopicText.safeParse(question);
  if (!parsedQuestion.success) return null;

  const [row] = await db
    .select({
      durationSeconds: recordings.durationSeconds,
      mimeType: recordings.mimeType,
      storyId: recordings.storyId,
      targetRoleId: recordings.targetRoleId,
      categorySlug: categories.slug,
    })
    .from(recordings)
    .innerJoin(topics, eq(topics.id, recordings.topicId))
    .innerJoin(categories, eq(categories.id, topics.categoryId))
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));
  if (!row) return null;

  const customTopic = await createCustomTopic(userId, row.categorySlug, parsedQuestion.data);
  if (!customTopic) return null;

  return {
    topic: customTopic,
    practiceHref: practiceAgainHref({
      topicId: customTopic.id,
      durationSeconds: row.durationSeconds,
      mimeType: row.mimeType,
      storyId: row.storyId,
      targetRoleId: row.targetRoleId,
    }),
  };
}
