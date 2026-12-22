import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { assessments, recordings, topics } from "@/db/schema";
import {
  createAssessedRecording,
  createCategory,
  createRecording,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { saveTestKeys } from "@/test/keys";
import { after, resetNextMocks } from "@/test/next";
import { streamOf, withTempStorage } from "@/test/storage";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);

import {
  createFollowUpTopicFromRecording,
  createRecordingRecord,
  deleteOwnedRecording,
  getOwnedRecording,
  getOwnedRecordingFile,
  getRecordingAssessmentState,
  triggerRecordingAssessment,
} from ".";

const temp = withTempStorage();

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
});

describe("recordings domain module", () => {
  it("scopes getOwnedRecording and getRecordingAssessmentState to the owner and handles malformed UUIDs", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const recording = await createAssessedRecording(alice.id, topic.id, { status: "done" });

    expect(await getOwnedRecording(alice.id, "not-a-uuid")).toBeNull();
    expect(await getOwnedRecording(bob.id, recording.id)).toBeNull();
    expect(await getOwnedRecording(alice.id, recording.id)).toMatchObject({
      id: recording.id,
      userId: alice.id,
      storageKey: recording.storageKey,
      mimeType: recording.mimeType,
      sizeBytes: recording.sizeBytes,
    });

    expect(await getRecordingAssessmentState(alice.id, "not-a-uuid")).toBeNull();
    expect(await getRecordingAssessmentState(bob.id, recording.id)).toBeNull();
    expect(await getRecordingAssessmentState(alice.id, recording.id)).toEqual({ status: "done", error: null });
  });

  it("projects only storageKey, mimeType, and sizeBytes in getOwnedRecordingFile and enforces ownership", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const recording = await createRecording(alice.id, topic.id, {
      mimeType: "audio/mp4",
      sizeBytes: 2048,
    });

    expect(await getOwnedRecordingFile(alice.id, "not-a-uuid")).toBeNull();
    expect(await getOwnedRecordingFile(bob.id, recording.id)).toBeNull();

    const file = await getOwnedRecordingFile(alice.id, recording.id);
    expect(file).toEqual({
      storageKey: recording.storageKey,
      mimeType: "audio/mp4",
      sizeBytes: 2048,
    });
    expect(Object.keys(file!).sort()).toEqual(["mimeType", "sizeBytes", "storageKey"]);
  });

  it("creates a recording record via createRecordingRecord", async () => {
    const alice = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "Topic");
    const id = randomUUID();

    await createRecordingRecord({
      id,
      userId: alice.id,
      topicId: topic.id,
      storyId: null,
      targetRoleId: null,
      storageKey: `${alice.id}/${id}.webm`,
      mimeType: "video/webm",
      sizeBytes: 512,
      durationSeconds: 45,
    });

    const owned = await getOwnedRecording(alice.id, id);
    expect(owned).toMatchObject({ id, sizeBytes: 512, durationSeconds: 45, mimeType: "video/webm" });
  });

  it("deletes storage file and database row only for the owner", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "Topic");
    const recording = await createRecording(alice.id, topic.id);
    await temp.storage().put(recording.storageKey, streamOf("audio-bytes"));

    expect(await deleteOwnedRecording(alice.id, "not-a-uuid")).toBe(false);
    expect(await deleteOwnedRecording(bob.id, recording.id)).toBe(false);
    expect(await db.select().from(recordings).where(eq(recordings.id, recording.id))).toHaveLength(1);

    expect(await deleteOwnedRecording(alice.id, recording.id)).toBe(true);
    expect(await db.select().from(recordings).where(eq(recordings.id, recording.id))).toHaveLength(0);
    await expect(stat(path.join(temp.root, recording.storageKey))).rejects.toThrow();
  });

  it("triggers assessment only for an owned recording with a valid UUID", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    await saveTestKeys(alice.id);
    await saveTestKeys(bob.id);
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "Topic");
    const recording = await createRecording(alice.id, topic.id);

    expect(await triggerRecordingAssessment(alice.id, "not-a-uuid")).toBeNull();
    expect(await triggerRecordingAssessment(bob.id, recording.id)).toBeNull();
    expect(after).not.toHaveBeenCalled();

    expect(await triggerRecordingAssessment(alice.id, recording.id)).toBe("started");
    expect(await db.select().from(assessments).where(eq(assessments.recordingId, recording.id))).toHaveLength(1);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it("creates a private follow-up custom topic and retake href scoped to the owner", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a conflict.");
    const role = await createTargetRole(alice.id);
    const story = await createStory(alice.id);
    const recording = await createRecording(alice.id, topic.id, {
      mimeType: "audio/webm",
      durationSeconds: 290,
      targetRoleId: role.id,
      storyId: story.id,
    });

    expect(await createFollowUpTopicFromRecording(alice.id, "not-a-uuid", "Valid question?")).toBeNull();
    expect(await createFollowUpTopicFromRecording(bob.id, recording.id, "Valid question?")).toBeNull();
    expect(await createFollowUpTopicFromRecording(alice.id, recording.id, "  ")).toBeNull();

    const created = await createFollowUpTopicFromRecording(
      alice.id,
      recording.id,
      "  What metric moved after your fix?  ",
    );
    expect(created).not.toBeNull();
    expect(created!.topic.text).toBe("What metric moved after your fix?");
    const url = new URL(created!.practiceHref, "http://localhost");
    expect(url.pathname).toBe("/practice");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      topic: created!.topic.id,
      speak: "300",
      mode: "audio",
      story: story.id,
      role: role.id,
    });
    expect(await db.select().from(topics).where(eq(topics.source, "custom"))).toHaveLength(1);
  });
});
