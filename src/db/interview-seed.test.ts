import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as createRecordingRoute } from "@/app/api/recordings/route";
import { POST as nextTopicRoute } from "@/app/api/topics/next/route";
import { GET as getTopics } from "@/app/api/topics/route";
import { assessments, recordings } from "@/db/schema";
import { seedCategories, seedCategoriesAndTopics } from "@/db/seed-data";
import { signIn } from "@/test/auth";
import { db, resetDb } from "@/test/db";
import { saveTestKeys } from "@/test/keys";
import { afterSettled, resetNextMocks } from "@/test/next";
import { withTempStorage } from "@/test/storage";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));

withTempStorage();

beforeEach(async () => {
  await resetDb();
  resetNextMocks();
  await seedCategoriesAndTopics(db);
});

afterEach(() => vi.restoreAllMocks());

const deepgramSuccess = {
  metadata: { duration: 15 },
  results: {
    channels: [
      {
        alternatives: [
          {
            transcript:
              "Today I lead platform reliability. Previously I built distributed queues. Next I want to scale this team.",
            words: [
              { word: "today", punctuated_word: "Today", start: 0, end: 0.4, confidence: 0.99 },
              { word: "i", punctuated_word: "I", start: 0.5, end: 0.7, confidence: 0.99 },
              { word: "lead", punctuated_word: "lead", start: 0.8, end: 1.1, confidence: 0.99 },
            ],
          },
        ],
      },
    ],
  },
};

describe("interview categories end-to-end practice and recording flow", () => {
  it("lists topics, draws an unseen topic, records and assesses against the new interview frameworks", async () => {
    const user = await signIn();
    await saveTestKeys(user.id);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(deepgramSuccess)));

    for (const category of seedCategories) {
      const listRes = await getTopics(new Request(`http://localhost/api/topics?category=${category.slug}`));
      expect(listRes.status).toBe(200);
      const listed = (await listRes.json()) as { topics: { id: string; text: string }[] };
      expect(listed.topics.length).toBe(category.topics.length);
    }

    // Draw an unseen topic from Intro & Pitch (present_past_future framework) and record it.
    const nextRes = await nextTopicRoute(
      new Request("http://localhost/api/topics/next", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "intro-pitch" }),
      }),
    );
    expect(nextRes.status).toBe(200);
    const { topic } = (await nextRes.json()) as { topic: { id: string; text: string } };
    expect(topic.id).toBeTruthy();

    const uploadRes = await createRecordingRoute(
      new Request(`http://localhost/api/recordings?topicId=${topic.id}&durationSeconds=60`, {
        method: "POST",
        headers: { "Content-Type": "audio/webm" },
        body: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]),
      }),
    );
    expect(uploadRes.status).toBe(201);
    const { id: recordingId } = (await uploadRes.json()) as { id: string };

    await afterSettled();

    const [rec] = await db.select().from(recordings);
    const [assessment] = await db.select().from(assessments);
    expect(rec.id).toBe(recordingId);
    expect(rec.topicId).toBe(topic.id);
    expect(assessment.status).toBe("done");
    expect(assessment.totalScore).toBeGreaterThan(0);
  });
});
