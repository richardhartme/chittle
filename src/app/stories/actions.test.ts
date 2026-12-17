import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { recordings, stories, topics } from "@/db/schema";
import { signIn } from "@/test/auth";
import { createCategory, createRecording, createStory, createTopic, createUser, db, resetDb } from "@/test/db";
import { redirectedTo, refresh, resetNextMocks } from "@/test/next";

import { createStoryAction, deleteStoryAction, rehearseStoryAction, updateStoryAction } from "./actions";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);

const form = (fields: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) data.append(key, item);
    } else {
      data.set(key, value);
    }
  }
  return data;
};

beforeEach(async () => {
  await resetDb();
  resetNextMocks();
});

describe("createStoryAction", () => {
  it("redirects signed-out speakers to /login", async () => {
    expect(await redirectedTo(() => createStoryAction(undefined, form({ title: "A story" })))).toBe("/login");
    expect(await db.select().from(stories)).toHaveLength(0);
  });

  it("creates a story with S/T/A/R notes, competencies, and readiness, then redirects to its detail page", async () => {
    const user = await signIn();

    const target = await redirectedTo(() =>
      createStoryAction(
        undefined,
        form({
          title: "Resolving an architecture deadlock",
          situation: "Two teams disagreed on event schema ownership",
          task: "Align both teams before Q3 freeze",
          action: "Ran a trade-off workshop and wrote an ADR",
          result: "Shipped on time with zero schema regressions",
          competencies: ["conflict", "ambiguity"],
          readiness: "practising",
        }),
      ),
    );

    const rows = await db.select().from(stories).where(eq(stories.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(target).toBe(`/stories/${rows[0].id}`);
    expect(rows[0]).toMatchObject({
      userId: user.id,
      title: "Resolving an architecture deadlock",
      situation: "Two teams disagreed on event schema ownership",
      task: "Align both teams before Q3 freeze",
      action: "Ran a trade-off workshop and wrote an ADR",
      result: "Shipped on time with zero schema regressions",
      competencies: ["conflict", "ambiguity"],
      readiness: "practising",
    });
  });

  it("rejects blank titles without creating a row", async () => {
    await signIn();

    expect(await createStoryAction(undefined, form({ title: "   " }))).toEqual({
      error: "Give your story a title.",
    });
    expect(await db.select().from(stories)).toHaveLength(0);
  });

  it("rejects invalid competency IDs without creating a row", async () => {
    await signIn();

    expect(
      await createStoryAction(
        undefined,
        form({
          title: "Valid title",
          competencies: ["ownership", "invented_competency"],
        }),
      ),
    ).toEqual({
      error: "Choose competencies from the list.",
    });
    expect(await db.select().from(stories)).toHaveLength(0);
  });

  it("rejects invalid readiness values without creating a row", async () => {
    await signIn();

    expect(
      await createStoryAction(
        undefined,
        form({
          title: "Valid title",
          readiness: "polished",
        }),
      ),
    ).toEqual({
      error: "Choose a valid readiness status.",
    });
    expect(await db.select().from(stories)).toHaveLength(0);
  });
});

describe("updateStoryAction", () => {
  it("redirects signed-out speakers to /login", async () => {
    const owner = await createUser();
    const story = await createStory(owner.id, { title: "Original" });

    expect(await redirectedTo(() => updateStoryAction(undefined, form({ storyId: story.id, title: "Updated" })))).toBe(
      "/login",
    );
  });

  it("updates the speaker's own story and refreshes the route", async () => {
    const user = await signIn();
    const story = await createStory(user.id, {
      title: "Original title",
      situation: "Old S",
      competencies: ["ownership"],
      readiness: "draft",
    });

    const result = await updateStoryAction(
      undefined,
      form({
        storyId: story.id,
        title: "Updated title",
        situation: "New S",
        task: "New T",
        action: "New A",
        result: "New R",
        competencies: ["ownership", "impact"],
        readiness: "ready",
      }),
    );

    expect(result).toEqual({ saved: true });
    expect(refresh).toHaveBeenCalledTimes(1);

    const [saved] = await db.select().from(stories).where(eq(stories.id, story.id));
    expect(saved).toMatchObject({
      title: "Updated title",
      situation: "New S",
      task: "New T",
      action: "New A",
      result: "New R",
      competencies: ["ownership", "impact"],
      readiness: "ready",
    });
  });

  it("rejects invalid competency IDs on update and leaves the story untouched", async () => {
    const user = await signIn();
    const story = await createStory(user.id, { title: "Keep me", competencies: ["ownership"] });

    expect(
      await updateStoryAction(
        undefined,
        form({
          storyId: story.id,
          title: "Keep me",
          competencies: ["bogus"],
          readiness: "draft",
        }),
      ),
    ).toEqual({ error: "Choose competencies from the list." });

    const [saved] = await db.select().from(stories).where(eq(stories.id, story.id));
    expect(saved.competencies).toEqual(["ownership"]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("rejects cross-user updates and invalid story IDs cleanly", async () => {
    const owner = await createUser("owner@example.com");
    const story = await createStory(owner.id, { title: "Owner story" });
    await signIn("attacker@example.com");

    expect(
      await updateStoryAction(
        undefined,
        form({
          storyId: story.id,
          title: "Hijacked",
          readiness: "ready",
        }),
      ),
    ).toEqual({ error: "Story not found." });

    expect(
      await updateStoryAction(
        undefined,
        form({
          storyId: "not-a-uuid",
          title: "Hijacked",
          readiness: "ready",
        }),
      ),
    ).toEqual({ error: "Story not found." });

    const [saved] = await db.select().from(stories).where(eq(stories.id, story.id));
    expect(saved.title).toBe("Owner story");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("deleteStoryAction", () => {
  it("redirects signed-out speakers to /login", async () => {
    const owner = await createUser();
    const story = await createStory(owner.id);

    expect(await redirectedTo(() => deleteStoryAction(form({ storyId: story.id })))).toBe("/login");
    expect(await db.select().from(stories)).toHaveLength(1);
  });

  it("deletes the speaker's own story and redirects to /stories", async () => {
    const user = await signIn();
    const story = await createStory(user.id, { title: "To delete" });

    expect(await redirectedTo(() => deleteStoryAction(form({ storyId: story.id })))).toBe("/stories");
    expect(await db.select().from(stories)).toHaveLength(0);
  });

  it("does not delete another speaker's story or crash on invalid IDs", async () => {
    const owner = await createUser("owner@example.com");
    const story = await createStory(owner.id, { title: "Protected" });
    await signIn("other@example.com");

    expect(await redirectedTo(() => deleteStoryAction(form({ storyId: story.id })))).toBe("/stories");
    expect(await redirectedTo(() => deleteStoryAction(form({ storyId: "bad-id" })))).toBe("/stories");

    const rows = await db.select().from(stories).where(eq(stories.id, story.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Protected");
  });

  it("detaches linked recordings without deleting them when the story is deleted", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you led a project.");
    const story = await createStory(user.id, { title: "To detach" });
    const rec = await createRecording(user.id, topic.id, { storyId: story.id });

    expect(await redirectedTo(() => deleteStoryAction(form({ storyId: story.id })))).toBe("/stories");

    const [remaining] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(remaining).toBeDefined();
    expect(remaining.storyId).toBeNull();
  });
});

describe("rehearseStoryAction", () => {
  it("redirects signed-out speakers to /login", async () => {
    const owner = await createUser();
    const story = await createStory(owner.id, { title: "A story" });

    expect(await redirectedTo(() => rehearseStoryAction(form({ storyId: story.id })))).toBe("/login");
  });

  it("creates a private free-rehearsal topic in behavioural and redirects straight to the record screen", async () => {
    const user = await signIn();
    await createCategory("behavioural", "Behavioural", "star");
    const story = await createStory(user.id, { title: "Zero-downtime migration" });

    const firstTarget = await redirectedTo(() => rehearseStoryAction(form({ storyId: story.id })));
    const secondTarget = await redirectedTo(() => rehearseStoryAction(form({ storyId: story.id })));

    const createdTopics = await db.select().from(topics);
    expect(createdTopics).toHaveLength(1);
    expect(createdTopics[0]).toMatchObject({
      userId: user.id,
      source: "custom",
      text: "Free rehearsal: Zero-downtime migration",
    });

    const expected = `/practice/record?topic=${createdTopics[0].id}&speak=120&mode=video&story=${story.id}`;
    expect(firstTarget).toBe(expected);
    expect(secondTarget).toBe(expected);
  });

  it("rejects another user's story or invalid storyId without creating a topic", async () => {
    const owner = await createUser("owner@example.com");
    await createCategory("behavioural", "Behavioural", "star");
    const story = await createStory(owner.id, { title: "Owner story" });
    await signIn("other@example.com");

    expect(await redirectedTo(() => rehearseStoryAction(form({ storyId: story.id })))).toBe("/stories");
    expect(await redirectedTo(() => rehearseStoryAction(form({ storyId: "not-a-uuid" })))).toBe("/stories");
    expect(await db.select().from(topics)).toHaveLength(0);
  });
});
