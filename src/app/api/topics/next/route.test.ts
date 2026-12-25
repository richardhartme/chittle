import Anthropic from "@anthropic-ai/sdk";
import OpenAI, { AuthenticationError as OpenAIAuthError } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { topics, userSeenTopics } from "@/db/schema";
import { resetRateLimits, setRateLimitClock } from "@/lib/rate-limit";
import { signIn } from "@/test/auth";
import { claudeFails, claudeReplies, claudeRepliesInTurn, resetClaudeMock, stream } from "@/test/claude";
import { createCategory, createTargetRole, createTopic, createUser, db, resetDb } from "@/test/db";
import { saveTestKeys } from "@/test/keys";
import { cookieJar, resetNextMocks } from "@/test/next";
import { openaiFails, openaiRefuses, resetOpenAIMock } from "@/test/openai";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

import { POST } from "./route";

const post = (body: unknown, contentType: string | null = "application/json") => {
  const headers = new Headers();
  if (contentType !== null) headers.set("Content-Type", contentType);
  return POST(
    new Request("http://localhost/api/topics/next", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
};

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  resetClaudeMock();
  resetRateLimits();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/topics/next", () => {
  it("requires sign-in", async () => {
    const res = await post({ category: "a" });
    expect(res.status).toBe(401);
  });

  it.each([
    ["malformed JSON", "{nope", "A category is required"],
    ["a missing category", {}, "A category is required"],
    ["an empty category", { category: "" }, "A category is required"],
    ["a whitespace-only category", { category: "   " }, "A category is required"],
    ["a non-uuid topicId", { category: "a", topicId: "123" }, "Invalid topic ID"],
    ["a non-uuid targetRoleId", { category: "a", targetRoleId: "123" }, "Invalid target role ID"],
  ])("rejects %s with a field-specific 400 error", async (_name, body, error) => {
    await signIn();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
  });

  it("returns an unseen topic from the category", async () => {
    const user = await signIn();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "Only topic");

    const res = await post({ category: "a" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ topic: { id: topic.id, text: "Only topic" } });
    expect(await db.select().from(userSeenTopics)).toEqual([
      expect.objectContaining({ userId: user.id, topicId: topic.id }),
    ]);
  });

  it("returns 404 once the user has seen every topic", async () => {
    await signIn();
    const category = await createCategory("a");
    await createTopic(category.id, "Only topic");

    expect((await post({ category: "a" })).status).toBe(200);
    const res = await post({ category: "a" });

    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/seen every topic/);
  });

  it("returns 404 distinguishing an unknown category from an exhausted topic pool", async () => {
    await signIn();
    const res = await post({ category: "nope" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "That category doesn't exist." });
  });

  describe("with a topicId", () => {
    it("returns the chosen topic, even if already seen", async () => {
      const user = await signIn();
      const category = await createCategory("a");
      const topic = await createTopic(category.id, "Chosen");

      for (let i = 0; i < 2; i++) {
        const res = await post({ category: "a", topicId: topic.id });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ topic: { id: topic.id, text: "Chosen" } });
      }
      expect(await db.select().from(userSeenTopics)).toHaveLength(1);
      expect((await db.select().from(userSeenTopics))[0].userId).toBe(user.id);
    });

    it("returns 404 if the topic isn't in that category", async () => {
      await signIn();
      const a = await createCategory("a");
      await createCategory("b");
      const topic = await createTopic(a.id, "In a");

      const res = await post({ category: "b", topicId: topic.id });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "That topic doesn't exist." });
    });
  });

  describe("with a targetRoleId", () => {
    it("generates and returns a private role-tailored topic owned by the speaker using their Anthropic key with maxRetries: 0", async () => {
      const user = await signIn();
      await saveTestKeys(user.id, { anthropic: "sk-ant-user-byok" });
      const category = await createCategory("behavioural", "Behavioural", "star");
      const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Stripe" });
      claudeReplies({ topics: ["Tell me about a high-stakes reliability decision at scale."] });

      const res = await post({ category: "behavioural", targetRoleId: role.id });

      expect(res.status).toBe(200);
      expect(Anthropic).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-ant-user-byok", maxRetries: 0 }));
      const data = await res.json();
      expect(data.topic.text).toBe("Tell me about a high-stakes reliability decision at scale.");

      const [stored] = await db.select().from(topics);
      expect(stored).toMatchObject({
        id: data.topic.id,
        categoryId: category.id,
        source: "generated",
        userId: user.id,
        targetRoleId: role.id,
      });

      // Another speaker cannot choose or access that private topic.
      await signIn("other@example.com");
      const otherRes = await post({ category: "behavioural", topicId: data.topic.id });
      expect(otherRes.status).toBe(404);
    });

    it("redacts the speaker key from error logs when BYOK role-topic generation fails", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const user = await signIn();
      await saveTestKeys(user.id, { anthropic: "sk-ant-super-secret" });
      await createCategory("behavioural", "Behavioural", "star");
      const role = await createTargetRole(user.id);
      claudeFails(new Error("Anthropic failed for sk-ant-super-secret"));

      const res = await post({ category: "behavioural", targetRoleId: role.id });

      expect(res.status).toBe(500);
      expect(JSON.stringify(log.mock.calls)).not.toContain("sk-ant-super-secret");
      log.mockRestore();
    });

    it("returns provider-named 502 errors on active provider auth failure or refusal without falling back", async () => {
      resetOpenAIMock();
      const user = await signIn();
      await saveTestKeys(user.id, { anthropic: "sk-ant-backup", openai: "sk-proj-active" }, "openai");
      await createCategory("behavioural", "Behavioural", "star");
      const role = await createTargetRole(user.id);

      openaiFails(new OpenAIAuthError(401, { error: "bad" }, "invalid sk-proj-active", new Headers()));
      const authRes = await post({ category: "behavioural", targetRoleId: role.id });
      expect(authRes.status).toBe(502);
      expect(await authRes.json()).toEqual({ error: "OpenAI rejected the key." });
      expect(OpenAI).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-proj-active", maxRetries: 0 }));
      expect(Anthropic).not.toHaveBeenCalled();

      openaiRefuses();
      const refusalRes = await post({ category: "behavioural", targetRoleId: role.id });
      expect(refusalRes.status).toBe(502);
      expect(await refusalRes.json()).toEqual({ error: "OpenAI declined the request." });
      expect(Anthropic).not.toHaveBeenCalled();
    });

    it("falls back to shared unseen topics and shared topic generation when the speaker has no Anthropic key", async () => {
      const user = await signIn();
      vi.stubEnv("ANTHROPIC_API_KEY", "sk-server-shared-key");
      const category = await createCategory("behavioural", "Behavioural", "star");
      const shared = await createTopic(category.id, "Shared interview question");
      const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Stripe" });

      const first = await post({ category: "behavioural", targetRoleId: role.id });
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ topic: { id: shared.id, text: "Shared interview question" } });
      expect(stream).not.toHaveBeenCalled();

      // Once predefined shared topics run out, falls back to generating shared topics (not private role ones).
      claudeReplies({ topics: ["Generated shared fallback question."] });
      const second = await post({ category: "behavioural", targetRoleId: role.id });
      expect(second.status).toBe(200);
      expect(await second.json()).toMatchObject({ topic: { text: "Generated shared fallback question." } });
      expect(Anthropic).toHaveBeenCalledWith(
        expect.objectContaining({ apiKey: "sk-server-shared-key", maxRetries: 0 }),
      );
      const generatedPrompt: string = stream.mock.calls[0][0].messages[0].content;
      expect(generatedPrompt).not.toContain("Stripe");
    });

    it("returns 404 for another user's targetRoleId", async () => {
      await signIn();
      await createCategory("behavioural", "Behavioural", "star");
      const theirs = await createTargetRole((await createUser()).id);

      const res = await post({ category: "behavioural", targetRoleId: theirs.id });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "That target role doesn't exist." });
    });

    it("returns 404 for an unknown targetRoleId", async () => {
      await signIn();
      await createCategory("behavioural", "Behavioural", "star");

      const res = await post({
        category: "behavioural",
        targetRoleId: "00000000-0000-4000-8000-000000000000",
      });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "That target role doesn't exist." });
    });
  });

  it("returns a friendly 500 when something throws", async () => {
    await signIn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const nextTopic = await import("@/lib/topics/next-topic");
    vi.spyOn(nextTopic, "nextTopic").mockRejectedValueOnce(new Error("boom"));

    const res = await post({ category: "a" });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Couldn't get a topic. Try again." });
  });

  it.each([
    ["missing Content-Type", null],
    ["text/plain", "text/plain"],
    ["application/x-www-form-urlencoded", "application/x-www-form-urlencoded"],
  ])("returns 415 when called with %s", async (_name, contentType) => {
    await signIn();
    const category = await createCategory("a");
    await createTopic(category.id, "Topic");

    const res = await post({ category: "a" }, contentType);

    expect(res.status).toBe(415);
  });

  it("accepts application/json with a charset parameter", async () => {
    await signIn();
    const category = await createCategory("a");
    await createTopic(category.id, "Topic");

    const res = await post({ category: "a" }, "Application/JSON; charset=utf-8");

    expect(res.status).toBe(200);
  });

  it("returns 429 with Retry-After when a speaker exceeds the per-speaker request limit", async () => {
    let now = 1_000_000;
    setRateLimitClock(() => now);
    await signIn("alice@example.com");
    const aliceCookie = cookieJar.get("chittle_session")!;
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "Repeatable");

    for (let i = 0; i < 30; i++) {
      expect((await post({ category: "a", topicId: topic.id })).status).toBe(200);
    }

    const limited = await post({ category: "a", topicId: topic.id });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);

    // Another speaker is unaffected.
    await signIn("bob@example.com");
    expect((await post({ category: "a", topicId: topic.id })).status).toBe(200);

    // After the 1-minute window elapses, Alice can draw topics again.
    now += 60 * 1000;
    cookieJar.set("chittle_session", aliceCookie);
    expect((await post({ category: "a", topicId: topic.id })).status).toBe(200);
  });

  it("enforces a per-category shared topic generation cooldown returning 429 without re-calling Anthropic", async () => {
    let now = 2_000_000;
    setRateLimitClock(() => now);
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-server-key");

    await createCategory("behavioural", "Behavioural", "star");
    await createCategory("opinion", "Opinion", "prep");
    await signIn("alice@example.com");

    claudeRepliesInTurn(
      { topics: ["Generated behavioural question 1"] },
      { topics: ["Generated opinion question 1"] },
      { topics: ["Generated behavioural question 2"] },
    );

    const first = await post({ category: "behavioural" });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ topic: { text: "Generated behavioural question 1" } });
    expect(stream).toHaveBeenCalledTimes(1);

    // Alice has seen the only generated topic; requesting another triggers the shared generation cooldown.
    const throttled = await post({ category: "behavioural" });
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(stream).toHaveBeenCalledTimes(1);

    // Another category is not blocked by behavioural's cooldown.
    const otherCategory = await post({ category: "opinion" });
    expect(otherCategory.status).toBe(200);
    expect(stream).toHaveBeenCalledTimes(2);

    // After the 5-minute cooldown elapses, shared generation in behavioural is allowed again.
    now += 5 * 60 * 1000;
    const afterCooldown = await post({ category: "behavioural" });
    expect(afterCooldown.status).toBe(200);
    expect(await afterCooldown.json()).toMatchObject({ topic: { text: "Generated behavioural question 2" } });
    expect(stream).toHaveBeenCalledTimes(3);
  });
});
