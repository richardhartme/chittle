import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { providerKeys, topics, userSeenTopics } from "@/db/schema";
import { resetRateLimits } from "@/lib/rate-limit";
import { findOrCreateRehearsalTopic } from "@/lib/stories";
import {
  createCategory,
  createCustomTopic,
  createSpeakerProfile,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { saveTestKeys } from "@/test/keys";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("./generate", () => ({
  canGenerateTopics: vi.fn(() => false),
  generateTopics: vi.fn(),
  generateRoleTopics: vi.fn(),
}));

import { canGenerateTopics, generateRoleTopics, generateTopics } from "./generate";
import { categoryTopics, chooseTopic, createCustomTopic as writeTopic, findTopic, nextTopic } from "./next-topic";

beforeEach(async () => {
  await resetDb();
  resetRateLimits();
  vi.mocked(canGenerateTopics).mockReset().mockReturnValue(false);
  vi.mocked(generateTopics).mockReset();
  vi.mocked(generateRoleTopics).mockReset();
});

afterEach(() => vi.restoreAllMocks());

const seenBy = async () => (await db.select().from(userSeenTopics)).map((s) => s.topicId);

const okTopic = (result: Awaited<ReturnType<typeof nextTopic>>) => {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") throw new Error(`Expected ok, got ${result.status}`);
  return result.topic;
};

describe("nextTopic", () => {
  it("returns category_not_found for an unknown category", async () => {
    const user = await createUser();
    expect(await nextTopic(user.id, "nope")).toEqual({ status: "category_not_found" });
  });

  it("returns exhausted for a category with no topics", async () => {
    const user = await createUser();
    const category = await createCategory("empty");
    expect(await nextTopic(user.id, category.slug)).toEqual({ status: "exhausted" });
  });

  it("returns a topic from the requested category and marks it as seen", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const other = await createCategory("b");
    const topic = await createTopic(category.id, "In category");
    await createTopic(other.id, "Elsewhere");

    const result = okTopic(await nextTopic(user.id, "a"));

    expect(result.id).toBe(topic.id);
    expect(await seenBy()).toEqual([topic.id]);
  });

  it("never repeats a topic for the same user, then runs out", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const created = await Promise.all(["one", "two", "three"].map((t) => createTopic(category.id, t)));

    const served = [];
    for (let i = 0; i < created.length; i++) served.push(okTopic(await nextTopic(user.id, "a")).id);

    expect(new Set(served)).toEqual(new Set(created.map((t) => t.id)));
    expect(await nextTopic(user.id, "a")).toEqual({ status: "exhausted" });
  });

  it("tracks seen topics per user", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "only one");

    expect(okTopic(await nextTopic(alice.id, "a")).id).toBe(topic.id);
    expect(await nextTopic(alice.id, "a")).toEqual({ status: "exhausted" });
    expect(okTopic(await nextTopic(bob.id, "a")).id).toBe(topic.id);
  });

  it("serves predefined topics before generated ones", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const generated = await Promise.all(["g1", "g2", "g3", "g4"].map((t) => createTopic(category.id, t, "generated")));
    const predefined = await Promise.all(["p1", "p2"].map((t) => createTopic(category.id, t, "predefined")));

    const first = okTopic(await nextTopic(user.id, "a"));
    const second = okTopic(await nextTopic(user.id, "a"));
    const third = okTopic(await nextTopic(user.id, "a"));

    expect(new Set([first.id, second.id])).toEqual(new Set(predefined.map((t) => t.id)));
    expect(generated.map((t) => t.id)).toContain(third.id);
  });

  it("never serves a custom topic, the user's own or anyone else's", async () => {
    const user = await createUser();
    const other = await createUser();
    const category = await createCategory("a");
    await createCustomTopic(user.id, category.id, "Mine");
    await createCustomTopic(other.id, category.id, "Theirs");

    expect(await nextTopic(user.id, "a")).toEqual({ status: "exhausted" });
  });

  describe("when topics run out", () => {
    it("does not generate if generation is unavailable", async () => {
      const user = await createUser();
      await createCategory("a");

      expect(await nextTopic(user.id, "a")).toEqual({ status: "exhausted" });
      expect(generateTopics).not.toHaveBeenCalled();
    });

    it("generates a new batch and serves from it", async () => {
      const user = await createUser();
      const category = await createCategory("a");
      vi.mocked(canGenerateTopics).mockReturnValue(true);
      vi.mocked(generateTopics).mockImplementation(async (c) => {
        await createTopic(c.id, "Fresh topic", "generated");
        return 1;
      });

      const result = okTopic(await nextTopic(user.id, "a"));

      expect(generateTopics).toHaveBeenCalledWith(expect.objectContaining({ id: category.id, slug: "a" }));
      expect(result.text).toBe("Fresh topic");
      expect(await seenBy()).toEqual([result.id]);
    });

    it("returns exhausted if generation adds nothing new", async () => {
      const user = await createUser();
      await createCategory("a");
      vi.mocked(canGenerateTopics).mockReturnValue(true);
      vi.mocked(generateTopics).mockResolvedValue(0);

      expect(await nextTopic(user.id, "a")).toEqual({ status: "exhausted" });
      expect(await seenBy()).toEqual([]);
    });

    it("does not generate while unseen topics remain", async () => {
      const user = await createUser();
      const category = await createCategory("a");
      await createTopic(category.id, "left");
      vi.mocked(canGenerateTopics).mockReturnValue(true);

      await nextTopic(user.id, "a");

      expect(generateTopics).not.toHaveBeenCalled();
    });

    it("propagates generation failures", async () => {
      const user = await createUser();
      await createCategory("a");
      vi.mocked(canGenerateTopics).mockReturnValue(true);
      vi.mocked(generateTopics).mockRejectedValue(new Error("API down"));

      await expect(nextTopic(user.id, "a")).rejects.toThrow("API down");
    });
  });
});

describe("categoryTopics", () => {
  it("lists only the category's shared topics, sorted by text", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const other = await createCategory("b");
    await createTopic(category.id, "Banana");
    await createTopic(category.id, "Apple");
    await createTopic(other.id, "Cherry");

    const result = await categoryTopics(user.id, "a");

    expect(result?.topics.map((t) => t.text)).toEqual(["Apple", "Banana"]);
    expect(Object.keys(result!.topics[0]).sort()).toEqual(["id", "text"]);
    expect(result?.customTopics).toEqual([]);
  });

  it("lists the user's custom topics in the category separately, newest first", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const other = await createCategory("b");
    const older = await createCustomTopic(user.id, category.id, "Older");
    await db
      .update(topics)
      .set({ createdAt: new Date("2026-01-01") })
      .where(eq(topics.id, older.id));
    const newer = await createCustomTopic(user.id, category.id, "Newer");
    await createCustomTopic(user.id, other.id, "Other category");
    await createTopic(category.id, "Shared");

    const result = await categoryTopics(user.id, "a");

    expect(result?.customTopics).toEqual([
      { id: newer.id, text: "Newer" },
      { id: older.id, text: "Older" },
    ]);
    expect(result?.topics.map((t) => t.text)).toEqual(["Shared"]);
  });

  it("leaves out other users' custom topics", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    await createCustomTopic((await createUser()).id, category.id, "Theirs");

    expect(await categoryTopics(user.id, "a")).toEqual({ topics: [], customTopics: [] });
  });

  it("returns null for an unknown category", async () => {
    const user = await createUser();
    expect(await categoryTopics(user.id, "nope")).toBeNull();
  });

  it("caps returned shared and custom topic lists at 200 items each", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    await db.insert(topics).values(
      Array.from({ length: 205 }, (_, i) => ({
        categoryId: category.id,
        text: `Shared topic ${String(i).padStart(3, "0")}`,
        source: "predefined" as const,
      })),
    );
    await db.insert(topics).values(
      Array.from({ length: 205 }, (_, i) => ({
        categoryId: category.id,
        text: `Custom topic ${String(i).padStart(3, "0")}`,
        source: "custom" as const,
        userId: user.id,
      })),
    );

    const result = await categoryTopics(user.id, "a");

    expect(result?.topics).toHaveLength(200);
    expect(result?.customTopics).toHaveLength(200);
  });

  it("includes topics the user has already seen", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    await createTopic(category.id, "seen");
    await nextTopic(user.id, "a");

    expect((await categoryTopics(user.id, "a"))?.topics).toHaveLength(1);
  });

  it("excludes private role-tailored generated topics and story free-rehearsal topics from customTopics", async () => {
    const user = await createUser();
    const behavioural = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);
    const story = await createStory(user.id, { title: "Zero-downtime migration" });

    const writtenCustom = await createCustomTopic(user.id, behavioural.id, "My own question");
    await findOrCreateRehearsalTopic(user.id, story);
    await db.insert(topics).values({
      categoryId: behavioural.id,
      text: "Role-tailored generated question",
      source: "generated",
      userId: user.id,
      targetRoleId: role.id,
    });

    const result = await categoryTopics(user.id, "behavioural");
    expect(result?.customTopics).toEqual([{ id: writtenCustom.id, text: "My own question" }]);
    expect(result?.topics).toEqual([]);
  });
});

describe("chooseTopic", () => {
  it("returns the topic and marks it as seen", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "pick me");

    const result = await chooseTopic(user.id, "a", topic.id);

    expect(result?.id).toBe(topic.id);
    expect(await seenBy()).toEqual([topic.id]);
  });

  it("can be repeated without error", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "again");

    await chooseTopic(user.id, "a", topic.id);
    expect((await chooseTopic(user.id, "a", topic.id))?.id).toBe(topic.id);
    expect(await seenBy()).toEqual([topic.id]);
  });

  it("stops a chosen topic being served as new", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "chosen");

    await chooseTopic(user.id, "a", topic.id);

    expect(await nextTopic(user.id, "a")).toEqual({ status: "exhausted" });
  });

  it("returns null when the topic is in a different category", async () => {
    const user = await createUser();
    const a = await createCategory("a");
    await createCategory("b");
    const topic = await createTopic(a.id, "in a");

    expect(await chooseTopic(user.id, "b", topic.id)).toBeNull();
    expect(await seenBy()).toEqual([]);
  });

  it("returns null for an unknown topic, malformed UUID, or unknown category", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "x");

    expect(await chooseTopic(user.id, "a", "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await chooseTopic(user.id, "a", "not-a-uuid")).toBeNull();
    expect(await chooseTopic(user.id, "nope", topic.id)).toBeNull();
  });
});

describe("choosing a custom topic", () => {
  it("returns the user's own custom topic", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createCustomTopic(user.id, category.id, "Mine");

    expect((await chooseTopic(user.id, "a", topic.id))?.id).toBe(topic.id);
  });

  it("returns null for another user's custom topic", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createCustomTopic((await createUser()).id, category.id, "Theirs");

    expect(await chooseTopic(user.id, "a", topic.id)).toBeNull();
    expect(await seenBy()).toEqual([]);
  });
});

describe("createCustomTopic", () => {
  it("saves a custom topic owned by the user in the category", async () => {
    const user = await createUser();
    const category = await createCategory("a");

    const topic = await writeTopic(user.id, "a", "Describe a time you changed your mind");

    expect(topic).toEqual(
      expect.objectContaining({
        categoryId: category.id,
        text: "Describe a time you changed your mind",
        source: "custom",
        userId: user.id,
      }),
    );
  });

  it("makes a new topic each time, even when the text matches an existing one", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const shared = await createTopic(category.id, "Same words");

    const first = await writeTopic(user.id, "a", "Same words");
    const second = await writeTopic(user.id, "a", "Same words");

    expect(new Set([shared.id, first!.id, second!.id]).size).toBe(3);
  });

  it("returns null for an unknown category", async () => {
    const user = await createUser();
    expect(await writeTopic(user.id, "nope", "A topic")).toBeNull();
    expect(await db.select().from(topics)).toEqual([]);
  });

  it("trims valid text and rejects invalid custom topic text via customTopicText", async () => {
    const user = await createUser();
    await createCategory("a");

    const trimmed = await writeTopic(user.id, "a", "  Valid custom question?  ");
    expect(trimmed?.text).toBe("Valid custom question?");

    await expect(writeTopic(user.id, "a", "  ")).rejects.toThrow();
    await expect(writeTopic(user.id, "a", "ab")).rejects.toThrow();
    await expect(writeTopic(user.id, "a", "x".repeat(301))).rejects.toThrow();
  });
});

describe("findTopic", () => {
  it("finds a shared topic with its category", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createTopic(category.id, "Shared");

    expect(await findTopic(user.id, topic.id)).toEqual({ id: topic.id, text: "Shared", category: "a" });
  });

  it("finds the user's own custom topic", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const topic = await createCustomTopic(user.id, category.id, "Mine");

    expect(await findTopic(user.id, topic.id)).toEqual({ id: topic.id, text: "Mine", category: "a" });
  });

  it("returns null for another user's custom topic, an unknown id, or a malformed UUID", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const theirs = await createCustomTopic((await createUser()).id, category.id, "Theirs");

    expect(await findTopic(user.id, theirs.id)).toBeNull();
    expect(await findTopic(user.id, "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await findTopic(user.id, "not-a-uuid")).toBeNull();
  });
});

describe("nextTopic with a Target Role", () => {
  it("rejects a Target Role owned by a different user without generating topics", async () => {
    const alice = await createUser();
    const bob = await createUser();
    await saveTestKeys(bob.id, { anthropic: "sk-ant-bob" });
    await createCategory("behavioural", "Behavioural", "star");
    const aliceRole = await createTargetRole(alice.id);

    const result = await nextTopic(bob.id, "behavioural", aliceRole);

    expect(result).toEqual({ status: "target_role_not_found" });
    expect(generateRoleTopics).not.toHaveBeenCalled();
    expect(generateTopics).not.toHaveBeenCalled();
  });

  it("generates and serves a private role-tailored topic using the speaker's Anthropic key, even if shared topics exist", async () => {
    const user = await createUser();
    await saveTestKeys(user.id, { anthropic: "sk-ant-user-byok" });
    const category = await createCategory("behavioural", "Behavioural", "star");
    await createTopic(category.id, "Generic predefined question");
    const role = await createTargetRole(user.id);
    const profile = await createSpeakerProfile(user.id, "Backend engineer");
    vi.mocked(generateRoleTopics).mockImplementation(async (uid, cat, targetRole) => {
      await db.insert(topics).values({
        categoryId: cat.id,
        text: "Tailored for this role",
        source: "generated",
        userId: uid,
        targetRoleId: targetRole.id,
      });
      return 1;
    });

    const result = okTopic(await nextTopic(user.id, "behavioural", role));

    expect(result.text).toBe("Tailored for this role");
    expect(result.userId).toBe(user.id);
    expect(result.targetRoleId).toBe(role.id);
    expect(generateRoleTopics).toHaveBeenCalledWith(user.id, category, role, profile, {
      provider: "anthropic",
      key: "sk-ant-user-byok",
    });
    expect(await seenBy()).toEqual([result.id]);
  });

  it("generates and serves a private role-tailored topic using the speaker's active OpenAI key", async () => {
    const user = await createUser();
    await saveTestKeys(user.id, { openai: "sk-proj-user-byok" });
    const category = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);
    vi.mocked(generateRoleTopics).mockImplementation(async (uid, cat, targetRole) => {
      await db.insert(topics).values({
        categoryId: cat.id,
        text: "Tailored via OpenAI",
        source: "generated",
        userId: uid,
        targetRoleId: targetRole.id,
      });
      return 1;
    });

    const result = okTopic(await nextTopic(user.id, "behavioural", role));

    expect(result.text).toBe("Tailored via OpenAI");
    expect(generateRoleTopics).toHaveBeenCalledWith(user.id, category, role, null, {
      provider: "openai",
      key: "sk-proj-user-byok",
    });
  });

  it("coalesces concurrent role-tailored generation requests so rapid double-clicks only call Claude once", async () => {
    const user = await createUser();
    await saveTestKeys(user.id, { anthropic: "sk-ant-user-byok" });
    await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);

    let releaseGeneration!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGeneration = resolve;
    });

    vi.mocked(generateRoleTopics).mockImplementation(async (uid, cat, targetRole) => {
      await gate;
      await db.insert(topics).values([
        { categoryId: cat.id, text: "Role question 1", source: "generated", userId: uid, targetRoleId: targetRole.id },
        { categoryId: cat.id, text: "Role question 2", source: "generated", userId: uid, targetRoleId: targetRole.id },
      ]);
      return 2;
    });

    const firstPromise = nextTopic(user.id, "behavioural", role);
    const secondPromise = nextTopic(user.id, "behavioural", role);
    releaseGeneration();

    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(generateRoleTopics).toHaveBeenCalledTimes(1);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
  });

  it("reuses unseen private topics already generated for that role before generating again", async () => {
    const user = await createUser();
    await saveTestKeys(user.id, { anthropic: "sk-ant-user-byok" });
    const category = await createCategory("behavioural", "Behavioural", "star");
    const roleA = await createTargetRole(user.id, { title: "Role A" });
    const roleB = await createTargetRole(user.id, { title: "Role B" });
    const [existingA] = await db
      .insert(topics)
      .values({
        categoryId: category.id,
        text: "Existing for Role A",
        source: "generated",
        userId: user.id,
        targetRoleId: roleA.id,
      })
      .returning();
    vi.mocked(generateRoleTopics).mockResolvedValue(0);

    const forA = okTopic(await nextTopic(user.id, "behavioural", roleA));
    expect(forA.id).toBe(existingA.id);
    expect(generateRoleTopics).not.toHaveBeenCalled();

    // Switching to Role B does not serve Role A's private topic.
    const forB = await nextTopic(user.id, "behavioural", roleB);
    expect(forB).toEqual({ status: "exhausted" });
    expect(generateRoleTopics).toHaveBeenCalledTimes(1);
  });

  it("falls back to shared unseen topics and shared topic generation when the speaker has no Anthropic key", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const shared = await createTopic(category.id, "Shared question");
    const role = await createTargetRole(user.id);
    vi.mocked(canGenerateTopics).mockReturnValue(true);
    vi.mocked(generateTopics).mockImplementation(async (c) => {
      await createTopic(c.id, "Fresh shared fallback topic", "generated");
      return 1;
    });

    const first = okTopic(await nextTopic(user.id, "behavioural", role));
    expect(first.id).toBe(shared.id);
    expect(generateRoleTopics).not.toHaveBeenCalled();
    expect(generateTopics).not.toHaveBeenCalled();

    // Once predefined shared topics run out, falls back to generating shared topics.
    const second = okTopic(await nextTopic(user.id, "behavioural", role));
    expect(second.text).toBe("Fresh shared fallback topic");
    expect(generateRoleTopics).not.toHaveBeenCalled();
    expect(generateTopics).toHaveBeenCalledTimes(1);
  });

  it("keeps private role-tailored topics invisible to other users", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const aliceRole = await createTargetRole(alice.id);
    const [privateTopic] = await db
      .insert(topics)
      .values({
        categoryId: category.id,
        text: "Alice's secret role question",
        source: "generated",
        userId: alice.id,
        targetRoleId: aliceRole.id,
      })
      .returning();

    expect(await nextTopic(bob.id, "behavioural")).toEqual({ status: "exhausted" });
    expect(await chooseTopic(bob.id, "behavioural", privateTopic.id)).toBeNull();
    expect(await findTopic(bob.id, privateTopic.id)).toBeNull();
    expect((await categoryTopics(bob.id, "behavioural"))?.customTopics).toEqual([]);
    expect((await categoryTopics(bob.id, "behavioural"))?.topics).toEqual([]);

    // Alice can still look up her own private role-tailored topic directly, but it does not leak into customTopics.
    expect(await findTopic(alice.id, privateTopic.id)).toEqual({
      id: privateTopic.id,
      text: "Alice's secret role question",
      category: "behavioural",
    });
    expect((await categoryTopics(alice.id, "behavioural"))?.customTopics).toEqual([]);
  });

  it("still generates role topics when Deepgram key is corrupt, and falls back to shared topics if Anthropic key is unreadable", async () => {
    const user = await createUser();
    await saveTestKeys(user.id, { deepgram: "dg-secret-1111", anthropic: "sk-ant-user-byok" });
    await db
      .update(providerKeys)
      .set({ encryptedKey: "corrupt-deepgram" })
      .where(and(eq(providerKeys.userId, user.id), eq(providerKeys.provider, "deepgram")));

    const category = await createCategory("behavioural", "Behavioural", "star");
    const shared = await createTopic(category.id, "Shared fallback question");
    const role = await createTargetRole(user.id);
    vi.mocked(generateRoleTopics).mockImplementation(async (uid, cat, targetRole) => {
      await db.insert(topics).values({
        categoryId: cat.id,
        text: "Tailored despite bad Deepgram key",
        source: "generated",
        userId: uid,
        targetRoleId: targetRole.id,
      });
      return 1;
    });

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const tailored = okTopic(await nextTopic(user.id, "behavioural", role));
    expect(tailored.text).toBe("Tailored despite bad Deepgram key");
    expect(consoleError).not.toHaveBeenCalled();

    // Corrupting the Anthropic key falls back cleanly to shared unseen topics without throwing.
    await db
      .update(providerKeys)
      .set({ encryptedKey: "corrupt-anthropic" })
      .where(and(eq(providerKeys.userId, user.id), eq(providerKeys.provider, "anthropic")));
    vi.mocked(generateRoleTopics).mockClear();

    const fallback = okTopic(await nextTopic(user.id, "behavioural", role));
    expect(fallback.id).toBe(shared.id);
    expect(generateRoleTopics).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledTimes(1);
  });
});
