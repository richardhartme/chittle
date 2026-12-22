import { stat } from "node:fs/promises";
import path from "node:path";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { assessments, recordings, topics, transcripts } from "@/db/schema";
import { measure } from "@/lib/assessment/measure";
import { scoreJudgement } from "@/lib/assessment/score";
import { SCORING_VERSION } from "@/lib/assessment/version";
import { focusVotesOn } from "@/lib/focus-votes";
import { signIn } from "@/test/auth";
import { claudeReplies, resetClaudeMock, stream } from "@/test/claude";
import {
  createCategory,
  createRecording,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { formDataOf as form } from "@/test/form";
import { judgementFixture, wordsOf } from "@/test/judgement";
import { saveTestKeys } from "@/test/keys";
import { after, afterSettled, redirectedTo, refresh, resetNextMocks } from "@/test/next";
import { streamOf, withTempStorage } from "@/test/storage";

import { assessRecording, deleteRecording, practiseFollowUp, setFocusVote } from "./actions";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));

const temp = withTempStorage();

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  resetClaudeMock();
});

afterEach(() => vi.restoreAllMocks());

describe("assessRecording", () => {
  let topicId: string;

  beforeEach(async () => {
    topicId = (await createTopic((await createCategory("a")).id, "A topic")).id;
    stream.mockClear();
    claudeReplies(judgementFixture());
  });

  const assessmentOf = async (recordingId: string) =>
    (await db.select().from(assessments).where(eq(assessments.recordingId, recordingId)))[0];

  /** A recording assessed at scoring version 1, with its transcript stored. */
  async function assessedRecording(userId: string) {
    const recording = await createRecording(userId, topicId);
    const text = "We should ship it now because the tests pass.";
    await db.insert(transcripts).values({ recordingId: recording.id, text, words: wordsOf(text), audioSeconds: 4 });
    await db.insert(assessments).values({
      recordingId: recording.id,
      status: "done",
      startedAt: new Date(Date.now() - 60_000),
      completedAt: new Date(),
      scoringVersion: 1,
      pronunciationScore: 1,
      fillerRateScore: 1,
      paceScore: 1,
    });
    return recording;
  }

  it("requires sign-in", async () => {
    expect(await redirectedTo(() => assessRecording(form({})))).toBe("/login");
  });

  it("re-assesses a done recording from its stored transcript, without calling Deepgram", async () => {
    const user = await signIn();
    await saveTestKeys(user.id);
    const recording = await assessedRecording(user.id);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await assessRecording(form({ recordingId: recording.id }));
    await afterSettled();

    expect(after).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(stream).toHaveBeenCalledTimes(2);
    const row = await assessmentOf(recording.id);
    expect(row).toMatchObject({
      status: "done",
      error: null,
      scoringVersion: SCORING_VERSION,
      substanceScore: 120,
      structureScore: 200,
    });
    expect(row.pronunciationScore).toBe(125); // every word heard clearly, no longer the old 1
    expect(row.result?.judged?.overview).toBe("A clear answer that could open more strongly.");
    expect(refresh).toHaveBeenCalled();
  });

  it("doesn't re-assess another speaker's recording or a malformed id", async () => {
    const other = await createUser();
    await saveTestKeys(other.id);
    const recording = await assessedRecording(other.id);
    await signIn();

    await assessRecording(form({ recordingId: recording.id }));
    await assessRecording(form({ recordingId: "not-a-uuid" }));

    expect(after).not.toHaveBeenCalled();
    expect(await assessmentOf(recording.id)).toMatchObject({ status: "done", scoringVersion: 1 });
  });
});

describe("setFocusVote", () => {
  const areas = ["Open with your point", "Cut the hedges"];

  /** A recording whose done assessment lists `areas` as its areas to improve. */
  async function judgedRecording(userId: string) {
    const topic = await createTopic((await createCategory()).id);
    const recording = await createRecording(userId, topic.id);
    const words = wordsOf("We should ship it now.");
    const measured = measure(words, 2);
    const { judged } = scoreJudgement({
      judgement: judgementFixture({ areasToImprove: areas }),
      measured,
      words,
      durationSeconds: 2,
    });
    await db.insert(assessments).values({
      recordingId: recording.id,
      status: "done",
      startedAt: new Date(Date.now() - 60_000),
      completedAt: new Date(),
      scoringVersion: 3,
      result: { measured, judged },
    });
    return recording;
  }

  it("stores a vote on an area to improve", async () => {
    const user = await signIn();
    const recording = await judgedRecording(user.id);

    expect(await setFocusVote(recording.id, "Cut the hedges", "up")).toEqual({ saved: true });

    expect(await focusVotesOn(user.id, recording.id)).toEqual({ "Cut the hedges": "up" });
  });

  it("changes a vote, and clears it", async () => {
    const user = await signIn();
    const recording = await judgedRecording(user.id);
    await setFocusVote(recording.id, "Cut the hedges", "up");
    await setFocusVote(recording.id, "Open with your point", "up");

    expect(await setFocusVote(recording.id, "Cut the hedges", "down")).toEqual({ saved: true });
    expect(await focusVotesOn(user.id, recording.id)).toEqual({
      "Cut the hedges": "down",
      "Open with your point": "up",
    });

    expect(await setFocusVote(recording.id, "Cut the hedges", null)).toEqual({ saved: true });
    expect(await focusVotesOn(user.id, recording.id)).toEqual({ "Open with your point": "up" });
  });

  it("requires sign-in", async () => {
    expect(await redirectedTo(() => setFocusVote(crypto.randomUUID(), "Cut the hedges", "up"))).toBe("/login");
  });

  it("refuses another speaker's recording", async () => {
    const other = await createUser();
    const recording = await judgedRecording(other.id);
    await signIn();

    expect(await setFocusVote(recording.id, "Cut the hedges", "up")).toEqual({ error: expect.any(String) });
    expect(await focusVotesOn(other.id, recording.id)).toEqual({});
  });

  it("refuses an area that isn't in the assessment", async () => {
    const user = await signIn();
    const recording = await judgedRecording(user.id);

    expect(await setFocusVote(recording.id, "Speak more slowly", "up")).toEqual({ error: expect.any(String) });
    expect(await focusVotesOn(user.id, recording.id)).toEqual({});
  });

  it("refuses a recording that isn't assessed, and a malformed vote", async () => {
    const user = await signIn();
    const recording = await createRecording(user.id, (await createTopic((await createCategory()).id)).id);
    const judged = await judgedRecording(user.id);

    expect(await setFocusVote(recording.id, "Cut the hedges", "up")).toEqual({ error: expect.any(String) });
    expect(await setFocusVote(judged.id, "Cut the hedges", "sideways" as Parameters<typeof setFocusVote>[2])).toEqual({
      error: expect.any(String),
    });
    expect(await setFocusVote("nope", "Cut the hedges", "up")).toEqual({ error: expect.any(String) });
    expect(await focusVotesOn(user.id, judged.id)).toEqual({});
  });
});

describe("deleteRecording", () => {
  let topicId: string;

  beforeEach(async () => {
    topicId = (await createTopic((await createCategory("a")).id, "A topic")).id;
  });

  const exists = (key: string) =>
    stat(path.join(temp.root, key)).then(
      () => true,
      () => false,
    );

  it("requires sign-in", async () => {
    expect(await redirectedTo(() => deleteRecording(form({})))).toBe("/login");
  });

  it("deletes the row and the stored file, then redirects to the library", async () => {
    const user = await signIn();
    const recording = await createRecording(user.id, topicId);
    await temp.storage().put(recording.storageKey, streamOf("video"));

    expect(await redirectedTo(() => deleteRecording(form({ recordingId: recording.id })))).toBe("/library");

    expect(await db.select().from(recordings)).toHaveLength(0);
    expect(await exists(recording.storageKey)).toBe(false);
  });

  it("does not touch another user's recording", async () => {
    const other = await createUser();
    const recording = await createRecording(other.id, topicId);
    await temp.storage().put(recording.storageKey, streamOf("video"));
    await signIn();

    expect(await redirectedTo(() => deleteRecording(form({ recordingId: recording.id })))).toBe("/library");

    expect(await db.select().from(recordings)).toHaveLength(1);
    expect(await exists(recording.storageKey)).toBe(true);
  });

  it("redirects for an invalid id without deleting anything", async () => {
    const user = await signIn();
    await createRecording(user.id, topicId);

    expect(await redirectedTo(() => deleteRecording(form({ recordingId: "nope" })))).toBe("/library");
    expect(await redirectedTo(() => deleteRecording(new FormData()))).toBe("/library");
    expect(await db.select().from(recordings)).toHaveLength(1);
  });

  it("keeps the row if deleting the file fails, so it can be retried", async () => {
    const user = await signIn();
    const recording = await createRecording(user.id, topicId);
    vi.spyOn(temp.storage(), "delete").mockRejectedValueOnce(new Error("disk error"));

    await expect(deleteRecording(form({ recordingId: recording.id }))).rejects.toThrow("disk error");

    expect(await db.select().from(recordings)).toHaveLength(1);
  });
});

describe("practiseFollowUp", () => {
  it("creates a private custom topic in the recording's category and redirects to practice with context pre-filled", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you resolved a conflict.");
    const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Acme" });
    const story = await createStory(user.id, { title: "Payments migration" });
    const recording = await createRecording(user.id, topic.id, {
      mimeType: "audio/webm",
      durationSeconds: 280,
      targetRoleId: role.id,
      storyId: story.id,
    });

    const destination = await redirectedTo(() =>
      practiseFollowUp(
        form({
          recordingId: recording.id,
          question: "  What specific metric proved the conflict resolution worked?  ",
        }),
      ),
    );

    const created = await db.select().from(topics).where(eq(topics.source, "custom"));
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      categoryId: category.id,
      userId: user.id,
      source: "custom",
      text: "What specific metric proved the conflict resolution worked?",
    });

    expect(destination).not.toBeNull();
    const url = new URL(destination!, "http://localhost");
    expect(url.pathname).toBe("/practice");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      topic: created[0].id,
      speak: "300",
      mode: "audio",
      story: story.id,
      role: role.id,
    });
  });

  it("omits story and role params when the recording has neither attached, and carries video mode", async () => {
    const user = await signIn();
    const category = await createCategory("opinion", "Opinion / Case", "prep");
    const topic = await createTopic(category.id, "Should teams adopt monorepos?");
    const recording = await createRecording(user.id, topic.id, {
      mimeType: "video/webm",
      durationSeconds: 110,
    });

    const destination = await redirectedTo(() =>
      practiseFollowUp(
        form({
          recordingId: recording.id,
          question: "How would your answer change for a 10-person startup?",
        }),
      ),
    );

    const created = await db.select().from(topics).where(eq(topics.source, "custom"));
    expect(created).toHaveLength(1);
    expect(destination).not.toBeNull();
    const url = new URL(destination!, "http://localhost");
    expect(url.pathname).toBe("/practice");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      topic: created[0].id,
      speak: "120",
      mode: "video",
    });
  });

  it("ignores another user's recording without creating a topic", async () => {
    const other = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a mistake.");
    const recording = await createRecording(other.id, topic.id);

    await signIn();
    await practiseFollowUp(
      form({
        recordingId: recording.id,
        question: "What guardrails did you add afterwards?",
      }),
    );

    expect(await db.select().from(topics).where(eq(topics.source, "custom"))).toHaveLength(0);
  });

  it("ignores invalid recording IDs or invalid follow-up question text", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const recording = await createRecording(user.id, topic.id);

    await practiseFollowUp(form({ recordingId: "not-a-uuid", question: "Valid follow-up question?" }));
    await practiseFollowUp(form({ recordingId: recording.id, question: "  " }));
    await practiseFollowUp(form({ recordingId: recording.id, question: "a".repeat(301) }));

    expect(await db.select().from(topics).where(eq(topics.source, "custom"))).toHaveLength(0);
  });

  it("requires sign-in", async () => {
    expect(
      await redirectedTo(() =>
        practiseFollowUp(form({ recordingId: "00000000-0000-0000-0000-000000000000", question: "Why?" })),
      ),
    ).toBe("/login");
  });
});
