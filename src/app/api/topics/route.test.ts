import { beforeEach, describe, expect, it, vi } from "vitest";

import { topics } from "@/db/schema";
import { resetRateLimits, setRateLimitClock } from "@/lib/rate-limit";
import { findOrCreateRehearsalTopic } from "@/lib/stories";
import { signIn } from "@/test/auth";
import {
  createCategory,
  createCustomTopic,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { cookieJar, resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import { GET, POST } from "./route";

const get = (query = "") => GET(new Request(`http://localhost/api/topics${query}`));
const post = (body: unknown, contentType: string | null = "application/json") => {
  const headers = new Headers();
  if (contentType !== null) headers.set("Content-Type", contentType);
  return POST(
    new Request("http://localhost/api/topics", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
};

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  resetRateLimits();
});

describe("GET /api/topics", () => {
  it("requires sign-in", async () => {
    const res = await get("?category=a");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorised" });
  });

  it("requires a category", async () => {
    await signIn();
    const res = await get();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "A category is required" });
  });

  it("lists the category's topics alphabetically", async () => {
    await signIn();
    const category = await createCategory("a");
    const one = await createTopic(category.id, "Zebras");
    const two = await createTopic(category.id, "Aardvarks");

    const res = await get("?category=a");

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      topics: [
        { id: two.id, text: "Aardvarks" },
        { id: one.id, text: "Zebras" },
      ],
      customTopics: [],
    });
  });

  it("lists the user's own custom topics separately, excluding other users', role-tailored generated, and rehearsal topics", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);
    const story = await createStory(user.id, { title: "Rehearsed story" });
    const mine = await createCustomTopic(user.id, category.id, "Mine");
    await createCustomTopic((await createUser()).id, category.id, "Theirs");
    await findOrCreateRehearsalTopic(user.id, story);
    await db.insert(topics).values({
      categoryId: category.id,
      text: "Private role-tailored question",
      source: "generated",
      userId: user.id,
      targetRoleId: role.id,
    });

    const res = await get("?category=behavioural");

    expect(await res.json()).toEqual({ topics: [], customTopics: [{ id: mine.id, text: "Mine" }] });
  });

  it("returns 404 with private no-store caching for an unknown category", async () => {
    await signIn();
    const res = await get("?category=nope");
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "That category doesn't exist." });
  });

  it("returns a friendly 500 when the lookup fails", async () => {
    await signIn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const nextTopic = await import("@/lib/topics/next-topic");
    vi.spyOn(nextTopic, "categoryTopics").mockRejectedValueOnce(new Error("db down"));

    const res = await get("?category=a");

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Couldn't load topics. Try again." });
    vi.restoreAllMocks();
  });
});

describe("POST /api/topics", () => {
  it("requires sign-in", async () => {
    expect((await post({ category: "a", text: "A topic" })).status).toBe(401);
  });

  it("saves a custom topic for the user, trimmed, and returns it", async () => {
    const user = await signIn();
    const category = await createCategory("a");

    const res = await post({ category: "a", text: "  Describe a time you changed your mind  " });

    expect(res.status).toBe(201);
    const { topic } = await res.json();
    expect(topic).toEqual({ id: expect.any(String), text: "Describe a time you changed your mind" });
    expect(await db.select().from(topics)).toEqual([
      expect.objectContaining({ id: topic.id, categoryId: category.id, source: "custom", userId: user.id }),
    ]);
  });

  it.each([
    ["malformed JSON", "{nope", "A category is required"],
    ["a missing category", { text: "A topic" }, "A category is required"],
    ["a whitespace-only category", { category: "   ", text: "A topic" }, "A category is required"],
    ["missing text", { category: "a" }, "Write a topic of at least 3 characters."],
    ["numeric text", { category: "a", text: 12345 }, "Topic text must be a string."],
    ["object text", { category: "a", text: { value: "hello" } }, "Topic text must be a string."],
    ["text that's only spaces", { category: "a", text: "     " }, "Write a topic of at least 3 characters."],
    ["text under 3 characters", { category: "a", text: " ab " }, "Write a topic of at least 3 characters."],
    [
      "text over 300 characters",
      { category: "a", text: "x".repeat(301) },
      "Keep the topic to 300 characters or fewer.",
    ],
  ])("rejects %s", async (_name, body, error) => {
    await signIn();
    await createCategory("a");

    const res = await post(body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(await db.select().from(topics)).toEqual([]);
  });

  it("trims whitespace around the category slug", async () => {
    await signIn();
    await createCategory("a");

    const res = await post({ category: "  a  ", text: "A trimmed category topic" });
    expect(res.status).toBe(201);
  });

  it("accepts exactly 300 characters", async () => {
    await signIn();
    await createCategory("a");
    expect((await post({ category: "a", text: "x".repeat(300) })).status).toBe(201);
  });

  it("returns 404 for an unknown category", async () => {
    await signIn();
    const res = await post({ category: "nope", text: "A topic" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "That category doesn't exist." });
  });

  it("returns a friendly 500 when saving fails", async () => {
    await signIn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const nextTopic = await import("@/lib/topics/next-topic");
    vi.spyOn(nextTopic, "createCustomTopic").mockRejectedValueOnce(new Error("db down"));

    const res = await post({ category: "a", text: "A topic" });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Couldn't save your topic. Try again." });
    vi.restoreAllMocks();
  });

  it.each([
    ["missing Content-Type", null],
    ["text/plain", "text/plain"],
    ["application/x-www-form-urlencoded", "application/x-www-form-urlencoded"],
  ])("returns 415 when called with %s", async (_name, contentType) => {
    await signIn();
    await createCategory("a");

    const res = await post({ category: "a", text: "A topic" }, contentType);

    expect(res.status).toBe(415);
    expect(await db.select().from(topics)).toEqual([]);
  });

  it("accepts application/json with a charset parameter", async () => {
    await signIn();
    await createCategory("a");

    const res = await post({ category: "a", text: "A valid topic" }, "Application/JSON; charset=utf-8");

    expect(res.status).toBe(201);
  });

  it("returns 429 with Retry-After when a speaker exceeds the custom topic rate limit", async () => {
    let now = 1_000_000;
    setRateLimitClock(() => now);
    await signIn("alice@example.com");
    const aliceCookie = cookieJar.get("chittle_session")!;
    await createCategory("a");

    for (let i = 0; i < 20; i++) {
      expect((await post({ category: "a", text: `Custom question ${i}` })).status).toBe(201);
    }

    const limited = await post({ category: "a", text: "One too many" });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);

    // Another speaker is unaffected.
    await signIn("bob@example.com");
    expect((await post({ category: "a", text: "Bob's question" })).status).toBe(201);

    // After the 10-minute window elapses, Alice can save custom topics again.
    now += 10 * 60 * 1000;
    cookieJar.set("chittle_session", aliceCookie);
    expect((await post({ category: "a", text: "Allowed again" })).status).toBe(201);
  });
});
