import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { topics, userSeenTopics } from "@/db/schema";
import { resetRateLimits, setRateLimitClock } from "@/lib/rate-limit";
import { signIn } from "@/test/auth";
import { createCategory, createTargetRole, createTopic, createUser, db, resetDb } from "@/test/db";
import { saveTestKeys } from "@/test/keys";
import { cookieJar, resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

const createMessage = vi.fn();
vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn(function (this: { messages: { create: typeof createMessage } }) {
    this.messages = { create: createMessage };
  }),
}));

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
  await resetDb();
  resetNextMocks();
  resetRateLimits();
  createMessage.mockReset();
  vi.stubEnv("ANTHROPIC_API_KEY", "");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("POST /api/topics/next", () => {
  it("requires sign-in", async () => {
    const res = await post({ category: "a" });
    expect(res.status).toBe(401);
  });

  it.each([
    ["malformed JSON", "{nope"],
    ["a missing category", {}],
    ["an empty category", { category: "" }],
    ["a non-uuid topicId", { category: "a", topicId: "123" }],
    ["a non-uuid targetRoleId", { category: "a", targetRoleId: "123" }],
  ])("rejects %s", async (_name, body) => {
    await signIn();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "A category is required" });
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

  it("returns 404 for an unknown category", async () => {
    await signIn();
    expect((await post({ category: "nope" })).status).toBe(404);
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
    it("generates and returns a private role-tailored topic owned by the speaker using their Anthropic key", async () => {
      const user = await signIn();
      await saveTestKeys(user.id, { anthropic: "sk-ant-user-byok" });
      const category = await createCategory("behavioural", "Behavioural", "star");
      const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Stripe" });
      createMessage.mockResolvedValue({
        content: [{ type: "text", text: '["Tell me about a high-stakes reliability decision at scale."]' }],
      });

      const res = await post({ category: "behavioural", targetRoleId: role.id });

      expect(res.status).toBe(200);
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

    it("falls back to shared unseen topics when the speaker has no Anthropic key", async () => {
      const user = await signIn();
      vi.stubEnv("ANTHROPIC_API_KEY", "sk-server-must-not-be-used");
      const category = await createCategory("behavioural", "Behavioural", "star");
      const shared = await createTopic(category.id, "Shared interview question");
      const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Stripe" });

      const res = await post({ category: "behavioural", targetRoleId: role.id });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ topic: { id: shared.id, text: "Shared interview question" } });
      expect(createMessage).not.toHaveBeenCalled();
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

    createMessage.mockResolvedValueOnce({
      content: [{ type: "text", text: '["Generated behavioural question 1"]' }],
    });
    const first = await post({ category: "behavioural" });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ topic: { text: "Generated behavioural question 1" } });
    expect(createMessage).toHaveBeenCalledTimes(1);

    // Alice has seen the only generated topic; requesting another triggers the shared generation cooldown.
    const throttled = await post({ category: "behavioural" });
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(createMessage).toHaveBeenCalledTimes(1);

    // Another category is not blocked by behavioural's cooldown.
    createMessage.mockResolvedValueOnce({
      content: [{ type: "text", text: '["Generated opinion question 1"]' }],
    });
    const otherCategory = await post({ category: "opinion" });
    expect(otherCategory.status).toBe(200);
    expect(createMessage).toHaveBeenCalledTimes(2);

    // After the 5-minute cooldown elapses, shared generation in behavioural is allowed again.
    now += 5 * 60 * 1000;
    createMessage.mockResolvedValueOnce({
      content: [{ type: "text", text: '["Generated behavioural question 2"]' }],
    });
    const afterCooldown = await post({ category: "behavioural" });
    expect(afterCooldown.status).toBe(200);
    expect(await afterCooldown.json()).toMatchObject({ topic: { text: "Generated behavioural question 2" } });
    expect(createMessage).toHaveBeenCalledTimes(3);
  });
});
