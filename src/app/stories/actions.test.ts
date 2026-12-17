import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { assessments, recordings, stories, topics } from "@/db/schema";
import type { AssessmentResult } from "@/lib/assessment/result";
import { isCompetencyId } from "@/lib/competencies";
import { getStoryTakeHistory } from "@/lib/stories";
import { signIn } from "@/test/auth";
import {
  createAssessedRecording,
  createCategory,
  createRecording,
  createStory,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { judgementFixture } from "@/test/judgement";
import { redirectedTo, refresh, resetNextMocks } from "@/test/next";

import {
  createStoryAction,
  deleteStoryAction,
  prepareStoryDraftAction,
  promoteRecordingToStoryAction,
  rehearseStoryAction,
  updateStoryAction,
} from "./actions";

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

    const audioTarget = await redirectedTo(() => rehearseStoryAction(form({ storyId: story.id, mode: "audio" })));
    expect(audioTarget).toBe(`/practice/record?topic=${createdTopics[0].id}&speak=120&mode=audio&story=${story.id}`);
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

describe("prepareStoryDraftAction", () => {
  it("redirects signed-out speakers to /login", async () => {
    const owner = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you led a migration.");
    const rec = await createRecording(owner.id, topic.id);

    expect(await redirectedTo(() => prepareStoryDraftAction(rec.id))).toBe("/login");
  });

  it("pre-fills title, S/T/A/R bullets, and valid competency tags from an owned unlinked recording", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you handled a major production incident.");
    const rec = await createAssessedRecording(user.id, topic.id);

    await db
      .update(assessments)
      .set({
        result: {
          judged: {
            ...judgementFixture(),
            coachInsights: {
              ...judgementFixture().coachInsights,
              idealVersion: [
                { step: "Situation", text: "Checkout timed out during Black Friday traffic." },
                { step: "Task", text: "I was incident commander responsible for restoring payments." },
                { step: "Action", text: "I rolled back the cache change and added circuit breakers." },
                { step: "Result", text: "Restored 99.99% availability in 14 minutes." },
              ],
            },
          },
        } as unknown as AssessmentResult,
      })
      .where(eq(assessments.recordingId, rec.id));

    const result = await prepareStoryDraftAction(rec.id);
    expect("draft" in result).toBe(true);
    if (!("draft" in result)) return;

    expect(result.draft.title).toBe("Handled a major production incident");
    expect(result.draft.situation).toContain("Checkout timed out");
    expect(result.draft.task).toContain("incident commander");
    expect(result.draft.action).toContain("rolled back the cache change");
    expect(result.draft.result).toContain("99.99% availability");
    expect(result.draft.competencies.length).toBeGreaterThan(0);
    expect(result.draft.competencies.every((id) => isCompetencyId(id))).toBe(true);
  });

  it("rejects another user's recording, invalid IDs, and already-linked recordings", async () => {
    const owner = await createUser("owner@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const ownerRec = await createRecording(owner.id, topic.id);

    const speaker = await signIn("speaker@example.com");
    const existingStory = await createStory(speaker.id, { title: "Existing" });
    const linkedRec = await createRecording(speaker.id, topic.id, { storyId: existingStory.id });

    expect(await prepareStoryDraftAction(ownerRec.id)).toEqual({ error: "Recording not found." });
    expect(await prepareStoryDraftAction("not-a-uuid")).toEqual({ error: "Recording not found." });
    expect(await prepareStoryDraftAction(linkedRec.id)).toEqual({
      error: "This recording is already linked to a story.",
    });
  });
});

describe("promoteRecordingToStoryAction", () => {
  it("redirects signed-out speakers to /login without creating a story", async () => {
    const owner = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const rec = await createRecording(owner.id, topic.id);

    expect(
      await redirectedTo(() =>
        promoteRecordingToStoryAction(undefined, form({ recordingId: rec.id, title: "My story" })),
      ),
    ).toBe("/login");
    expect(await db.select().from(stories)).toHaveLength(0);
  });

  it("creates the story from edited draft fields, links the recording, and redirects to the story detail page", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you resolved a disagreement.");
    const rec = await createAssessedRecording(user.id, topic.id, { totalScore: 790 });

    const target = await redirectedTo(() =>
      promoteRecordingToStoryAction(
        undefined,
        form({
          recordingId: rec.id,
          title: "Unblocking the API contract disagreement",
          situation: "- Two squads blocked on v2 payload shape",
          task: "- Reach agreement before sprint start",
          action: "- Facilitated a 45-minute RFC review with concrete benchmarks",
          result: "- Shipped v2 on time and cut integration bugs by half",
          competencies: ["conflict", "collaboration"],
          readiness: "practising",
        }),
      ),
    );

    const createdStories = await db.select().from(stories).where(eq(stories.userId, user.id));
    expect(createdStories).toHaveLength(1);
    const story = createdStories[0];
    expect(target).toBe(`/stories/${story.id}`);
    expect(story).toMatchObject({
      title: "Unblocking the API contract disagreement",
      situation: "- Two squads blocked on v2 payload shape",
      task: "- Reach agreement before sprint start",
      action: "- Facilitated a 45-minute RFC review with concrete benchmarks",
      result: "- Shipped v2 on time and cut integration bugs by half",
      competencies: ["conflict", "collaboration"],
      readiness: "practising",
    });

    const [linkedRec] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(linkedRec.storyId).toBe(story.id);

    const history = await getStoryTakeHistory(user.id, story.id);
    expect(history.takeCount).toBe(1);
    expect(history.takes[0].id).toBe(rec.id);
    expect(history.bestScore).toBe(790);
  });

  it("rejects invalid form data without creating a story or linking the recording", async () => {
    const user = await signIn();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const rec = await createRecording(user.id, topic.id);

    expect(await promoteRecordingToStoryAction(undefined, form({ recordingId: rec.id, title: "   " }))).toEqual({
      error: "Give your story a title.",
    });

    expect(
      await promoteRecordingToStoryAction(
        undefined,
        form({ recordingId: rec.id, title: "Valid title", competencies: ["not_a_real_competency"] }),
      ),
    ).toEqual({ error: "Choose competencies from the list." });

    expect(await db.select().from(stories)).toHaveLength(0);
    const [untouched] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(untouched.storyId).toBeNull();
  });

  it("enforces ownership and prevents promoting another user's or already-linked recording", async () => {
    const owner = await createUser("owner@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const ownerRec = await createRecording(owner.id, topic.id);

    const attacker = await signIn("attacker@example.com");
    const existingStory = await createStory(attacker.id, { title: "Already linked" });
    const linkedRec = await createRecording(attacker.id, topic.id, { storyId: existingStory.id });

    expect(
      await promoteRecordingToStoryAction(
        undefined,
        form({ recordingId: ownerRec.id, title: "Hijacked story", competencies: ["ownership"] }),
      ),
    ).toEqual({ error: "Recording not found." });

    expect(
      await promoteRecordingToStoryAction(
        undefined,
        form({ recordingId: "bad-id", title: "Bad ID story", competencies: ["ownership"] }),
      ),
    ).toEqual({ error: "Recording not found." });

    expect(
      await promoteRecordingToStoryAction(
        undefined,
        form({ recordingId: linkedRec.id, title: "Duplicate", competencies: ["ownership"] }),
      ),
    ).toEqual({ error: "This recording is already linked to a story." });

    expect(await db.select().from(stories)).toHaveLength(1);
    const [untouchedOwnerRec] = await db.select().from(recordings).where(eq(recordings.id, ownerRec.id));
    expect(untouchedOwnerRec.storyId).toBeNull();
  });
});
