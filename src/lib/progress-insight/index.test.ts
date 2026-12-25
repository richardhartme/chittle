import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { progressInsights } from "@/db/schema";
import { claudeReplies, resetClaudeMock, stream } from "@/test/claude";
import { createAssessedRecording, createCategory, createTopic, createUser, db, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));

import { progressInsightState, refreshProgressInsight } from "./index";

let userId: string;
let topicId: string;

beforeEach(async () => {
  await resetDb();
  resetClaudeMock();
  userId = (await createUser()).id;
  topicId = (await createTopic((await createCategory("behavioural", "Behavioural", "star")).id)).id;
});

const storedInsight = async () =>
  (await db.select().from(progressInsights).where(eq(progressInsights.userId, userId)))[0];

describe("refreshProgressInsight", () => {
  it("does not let an older slow refresh overwrite a newer stored progress insight", async () => {
    await createAssessedRecording(userId, topicId, { totalScore: 600 });
    await createAssessedRecording(userId, topicId, { totalScore: 680 });

    let resolveOlder!: (text: string) => void;
    let resolveNewer!: (text: string) => void;
    let callCount = 0;

    stream.mockImplementation(() => {
      callCount++;
      const textPromise =
        callCount === 1
          ? new Promise<string>((resolve) => {
              resolveOlder = resolve;
            })
          : new Promise<string>((resolve) => {
              resolveNewer = resolve;
            });
      return {
        finalMessage: async () => ({
          stop_reason: "end_turn",
          content: [{ type: "text", text: JSON.stringify({ insight: await textPromise }) }],
        }),
      };
    });

    const olderRefresh = refreshProgressInsight(userId, { provider: "anthropic", key: "sk-ant-key" });
    // Ensure the newer refresh starts at a strictly later timestamp than the older one.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const newerRefresh = refreshProgressInsight(userId, { provider: "anthropic", key: "sk-ant-key" });

    // Wait until both refreshes have entered Claude.
    await vi.waitFor(() => expect(callCount).toBe(2));

    // Newer refresh finishes first and stores its insight.
    resolveNewer("Newer insight across three sessions.");
    await newerRefresh;
    expect((await storedInsight())?.text).toBe("Newer insight across three sessions.");

    // Older refresh finishes later and must NOT overwrite the newer insight.
    resolveOlder("Stale older insight.");
    await olderRefresh;
    expect((await storedInsight())?.text).toBe("Newer insight across three sessions.");
  });

  it("replaces an older stored insight when a newer refresh finishes", async () => {
    await createAssessedRecording(userId, topicId, { totalScore: 600 });
    await createAssessedRecording(userId, topicId, { totalScore: 680 });
    await db.insert(progressInsights).values({
      userId,
      text: "Previous insight.",
      generatedAt: new Date(Date.now() - 60_000),
    });
    claudeReplies({ insight: "Updated insight." });

    await refreshProgressInsight(userId, { provider: "anthropic", key: "sk-ant-key" });

    expect((await progressInsightState(userId)).insight?.text).toBe("Updated insight.");
  });
});
