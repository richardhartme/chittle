import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { recordings, stories, topics } from "@/db/schema";
import { CUSTOM_TOPIC_LENGTH } from "@/lib/practice";
import {
  createAssessedRecording,
  createCategory,
  createCustomTopic,
  createRecording,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { formDataOf as form } from "@/test/form";

import { freeRehearsalTopicText, isFreeRehearsalTopic, parseStoryFormData, storyInputSchema } from "./constants";

import {
  createStory,
  deleteStory,
  findOrCreateRehearsalTopic,
  getStory,
  getStoryBankCoverage,
  getStoryTakeHistory,
  listStories,
  updateStory,
} from "./index";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));

beforeEach(async () => {
  await resetDb();
});

describe("parseStoryFormData", () => {
  it("parses valid story fields, trims whitespace, and deduplicates competencies", () => {
    const result = parseStoryFormData(
      form({
        title: "  Migrating payments without downtime  ",
        situation: "  Legacy billing service hit peak load  ",
        task: "  Lead zero-downtime cutover  ",
        action: "  Built dual-write shadow verification  ",
        result: "  Cut p99 latency by 40%  ",
        competencies: ["ownership", "technical_depth", "ownership"],
        readiness: "practising",
      }),
    );

    expect(result).toEqual({
      success: true,
      data: {
        title: "Migrating payments without downtime",
        situation: "Legacy billing service hit peak load",
        task: "Lead zero-downtime cutover",
        action: "Built dual-write shadow verification",
        result: "Cut p99 latency by 40%",
        competencies: ["ownership", "technical_depth"],
        readiness: "practising",
      },
    });
  });

  it("defaults empty S/T/A/R notes, empty competencies, and draft readiness when omitted", () => {
    const result = parseStoryFormData(form({ title: "Incident command" }));

    expect(result).toEqual({
      success: true,
      data: {
        title: "Incident command",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      },
    });
  });

  it("rejects blank titles", () => {
    expect(parseStoryFormData(form({ title: "   " }))).toEqual({
      success: false,
      error: "Give your story a title.",
    });
  });

  it("rejects invalid competency IDs with the same message in both schema and form parser", () => {
    expect(
      parseStoryFormData(
        form({
          title: "Valid title",
          competencies: ["ownership", "not_a_real_competency"],
        }),
      ),
    ).toEqual({
      success: false,
      error: "Choose competencies from the list.",
    });

    const schemaResult = storyInputSchema.safeParse({
      title: "Valid title",
      competencies: ["ownership", "not_a_real_competency"],
    });
    expect(schemaResult.success).toBe(false);
    if (!schemaResult.success) {
      expect(schemaResult.error.issues[0]?.message).toBe("Choose competencies from the list.");
    }
  });

  it("rejects invalid readiness values", () => {
    expect(
      parseStoryFormData(
        form({
          title: "Valid title",
          readiness: "shipped",
        }),
      ),
    ).toEqual({
      success: false,
      error: "Choose a valid readiness status.",
    });
  });
});

describe("stories store", () => {
  it("creates, retrieves, lists, updates, and deletes a speaker's stories", async () => {
    const user = await createUser();

    const created = await createStory(user.id, {
      title: "Launching self-serve onboarding",
      situation: "Enterprise sign-ups took 3 weeks",
      task: "Reduce activation time",
      action: "Designed guided setup flow",
      result: "Cut onboarding to 15 minutes",
      competencies: ["ownership", "impact"],
      readiness: "draft",
    });

    expect(created.userId).toBe(user.id);
    expect(created.title).toBe("Launching self-serve onboarding");
    expect(created.competencies).toEqual(["ownership", "impact"]);
    expect(created.readiness).toBe("draft");

    expect(await getStory(user.id, created.id)).toEqual(created);
    expect(await listStories(user.id)).toEqual([created]);

    const updated = await updateStory(user.id, created.id, {
      title: "Launching self-serve onboarding (v2)",
      situation: "Enterprise sign-ups took 3 weeks",
      task: "Cut activation time below 1 day",
      action: "Built guided flow and automated provisioning",
      result: "Cut onboarding to 15 minutes and lifted conversion 18%",
      competencies: ["ownership", "impact", "execution"],
      readiness: "ready",
    });

    expect(updated?.title).toBe("Launching self-serve onboarding (v2)");
    expect(updated?.competencies).toEqual(["ownership", "impact", "execution"]);
    expect(updated?.readiness).toBe("ready");
    expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());

    expect(await deleteStory(user.id, created.id)).toBe(true);
    expect(await getStory(user.id, created.id)).toBeNull();
    expect(await listStories(user.id)).toEqual([]);
  });

  it("isolates stories across users and rejects invalid UUIDs cleanly", async () => {
    const owner = await createUser("owner@example.com");
    const other = await createUser("other@example.com");

    const story = await createStory(owner.id, {
      title: "Private story",
      situation: "S",
      task: "T",
      action: "A",
      result: "R",
      competencies: ["conflict"],
      readiness: "practising",
    });

    expect(await listStories(other.id)).toEqual([]);
    expect(await getStory(other.id, story.id)).toBeNull();
    expect(
      await updateStory(other.id, story.id, {
        title: "Hijacked",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      }),
    ).toBeNull();
    expect(await deleteStory(other.id, story.id)).toBe(false);

    // Owner's story remains untouched.
    expect((await getStory(owner.id, story.id))?.title).toBe("Private story");

    // Non-UUID IDs return null/false rather than throwing a Postgres error.
    expect(await getStory(owner.id, "not-a-uuid")).toBeNull();
    expect(
      await updateStory(owner.id, "not-a-uuid", {
        title: "Nope",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      }),
    ).toBeNull();
    expect(await deleteStory(owner.id, "not-a-uuid")).toBe(false);
  });

  it("orders listed stories by most recently updated first", async () => {
    const user = await createUser();
    const first = await createStory(user.id, {
      title: "First story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });
    const second = await createStory(user.id, {
      title: "Second story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });
    await db
      .update(stories)
      .set({ updatedAt: new Date("2026-01-01T10:00:00Z") })
      .where(eq(stories.id, first.id));
    await db
      .update(stories)
      .set({ updatedAt: new Date("2026-01-02T10:00:00Z") })
      .where(eq(stories.id, second.id));

    expect((await listStories(user.id)).map((s) => s.id)).toEqual([second.id, first.id]);

    await updateStory(user.id, first.id, {
      title: "First story (edited)",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["leadership"],
      readiness: "practising",
    });

    expect((await listStories(user.id)).map((s) => s.id)).toEqual([first.id, second.id]);
  });

  it("detaches linked recordings (set null) when a story is deleted, and keeps the story when a recording is deleted", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a conflict.");
    const story = await createStory(user.id, {
      title: "Schema disagreement",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["conflict"],
      readiness: "practising",
    });

    const recKeep = await createRecording(user.id, topic.id, { storyId: story.id });
    const recDelete = await createRecording(user.id, topic.id, { storyId: story.id });

    // Deleting a recording leaves the story intact.
    await db.delete(recordings).where(eq(recordings.id, recDelete.id));
    expect((await getStory(user.id, story.id))?.id).toBe(story.id);

    // Deleting the story detaches the remaining recording without deleting it.
    expect(await deleteStory(user.id, story.id)).toBe(true);
    expect(await db.select().from(stories)).toHaveLength(0);

    const [detached] = await db.select().from(recordings).where(eq(recordings.id, recKeep.id));
    expect(detached).toBeDefined();
    expect(detached.storyId).toBeNull();
  });
});

describe("free rehearsal helpers", () => {
  it("formats and recognises free rehearsal topic text capped at CUSTOM_TOPIC_LENGTH.max", () => {
    const text = freeRehearsalTopicText("Migrating payments without downtime");
    expect(text).toBe("Free rehearsal: Migrating payments without downtime");
    expect(isFreeRehearsalTopic(text)).toBe(true);
    expect(isFreeRehearsalTopic("Tell me about a time you led a migration.")).toBe(false);

    const longText = freeRehearsalTopicText("x".repeat(CUSTOM_TOPIC_LENGTH.max + 50));
    expect(longText).toHaveLength(CUSTOM_TOPIC_LENGTH.max);
  });

  it("creates and reuses a private custom topic linked structurally to the story", async () => {
    const user = await createUser();
    const other = await createUser("other@example.com");
    const behavioural = await createCategory("behavioural", "Behavioural", "star");
    const story = await createStory(user.id, {
      title: "Cutting checkout latency",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    const first = await findOrCreateRehearsalTopic(user.id, story);
    const second = await findOrCreateRehearsalTopic(user.id, story);

    expect(first).not.toBeNull();
    expect(second?.id).toBe(first?.id);
    expect(first?.categoryId).toBe(behavioural.id);
    expect(first?.source).toBe("custom");
    expect(first?.userId).toBe(user.id);
    expect(first?.storyId).toBe(story.id);
    expect(isFreeRehearsalTopic(first!.text)).toBe(true);

    // Another user gets their own private topic, never reusing the first user's.
    const otherTopic = await findOrCreateRehearsalTopic(other.id, story);
    expect(otherTopic?.id).not.toBe(first?.id);
    expect(otherTopic?.userId).toBe(other.id);
    expect(await db.select().from(topics)).toHaveLength(2);
  });

  it("reuses the same rehearsal topic after renaming a story so retake comparisons stay linked", async () => {
    const user = await createUser();
    await createCategory("behavioural", "Behavioural", "star");
    const story = await createStory(user.id, {
      title: "Original migration title",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    const beforeRename = await findOrCreateRehearsalTopic(user.id, story);
    const renamed = (await updateStory(user.id, story.id, {
      title: "Renamed zero-downtime migration",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "practising",
    }))!;
    const afterRename = await findOrCreateRehearsalTopic(user.id, renamed);

    expect(beforeRename).not.toBeNull();
    expect(afterRename?.id).toBe(beforeRename?.id);
    expect(afterRename?.storyId).toBe(story.id);
    expect(afterRename?.text).toBe("Free rehearsal: Renamed zero-downtime migration");
    expect(await db.select().from(topics)).toHaveLength(1);
  });

  it("creates distinct rehearsal topics for two stories that share the same title", async () => {
    const user = await createUser();
    await createCategory("behavioural", "Behavioural", "star");
    const storyA = await createStory(user.id, {
      title: "Database outage",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });
    const storyB = await createStory(user.id, {
      title: "Database outage",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    const topicA = await findOrCreateRehearsalTopic(user.id, storyA);
    const topicB = await findOrCreateRehearsalTopic(user.id, storyB);

    expect(topicA).not.toBeNull();
    expect(topicB).not.toBeNull();
    expect(topicA?.id).not.toBe(topicB?.id);
    expect(topicA?.storyId).toBe(storyA.id);
    expect(topicB?.storyId).toBe(storyB.id);
    expect(await db.select().from(topics)).toHaveLength(2);
  });

  it("resolves concurrent findOrCreateRehearsalTopic calls to a single topic without duplicates", async () => {
    const user = await createUser();
    await createCategory("behavioural", "Behavioural", "star");
    const story = await createStory(user.id, {
      title: "Concurrent rehearsal story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    const results = await Promise.all([
      findOrCreateRehearsalTopic(user.id, story),
      findOrCreateRehearsalTopic(user.id, story),
      findOrCreateRehearsalTopic(user.id, story),
    ]);

    expect(results[0]).not.toBeNull();
    expect(results[1]?.id).toBe(results[0]?.id);
    expect(results[2]?.id).toBe(results[0]?.id);
    expect(await db.select().from(topics)).toHaveLength(1);
  });

  it("enforces database constraints on topics.story_id and detaches cleanly on story deletion", async () => {
    const user = await createUser();
    const behavioural = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);
    const story = await createStory(user.id, {
      title: "Constrained story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    // story_id requires user_id to be non-null.
    await expect(
      db.insert(topics).values({
        categoryId: behavioural.id,
        text: "Invalid shared story topic",
        source: "generated",
        userId: null,
        storyId: story.id,
      }),
    ).rejects.toThrow();

    // story_id requires target_role_id to be null.
    await expect(
      db.insert(topics).values({
        categoryId: behavioural.id,
        text: "Invalid role+story topic",
        source: "custom",
        userId: user.id,
        targetRoleId: role.id,
        storyId: story.id,
      }),
    ).rejects.toThrow();

    const rehearsal = (await findOrCreateRehearsalTopic(user.id, story))!;
    expect(rehearsal.storyId).toBe(story.id);

    await deleteStory(user.id, story.id);
    const [afterDelete] = await db.select().from(topics).where(eq(topics.id, rehearsal.id));
    expect(afterDelete.storyId).toBeNull();
  });
});

describe("getStoryTakeHistory", () => {
  it("returns linked takes newest-first labelled by question angle or Free rehearsal with best score and chronological progression", async () => {
    const user = await createUser();
    const behavioural = await createCategory("behavioural", "Behavioural", "star");
    const walkthrough = await createCategory(
      "project-walkthrough",
      "Project / Technical Walkthrough",
      "context_tradeoffs_outcome",
    );
    const story = await createStory(user.id, {
      title: "Zero-downtime billing migration",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["ownership", "technical_depth"],
      readiness: "practising",
    });
    const otherStory = await createStory(user.id, {
      title: "Other story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    const rehearsalTopic = (await findOrCreateRehearsalTopic(user.id, story))!;
    const angleTopic = await createTopic(walkthrough.id, "Describe an architectural trade-off you made.");
    const unrelatedTopic = await createTopic(behavioural.id, "Unrelated question.");

    const t1 = new Date("2026-01-01T10:00:00Z");
    const t2 = new Date("2026-01-02T10:00:00Z");
    const t3 = new Date("2026-01-03T10:00:00Z");
    const t4 = new Date();

    const take1 = await createAssessedRecording(user.id, rehearsalTopic.id, {
      storyId: story.id,
      createdAt: t1,
      totalScore: 680,
    });
    const take2 = await createAssessedRecording(user.id, angleTopic.id, {
      storyId: story.id,
      createdAt: t2,
      totalScore: 810,
    });
    const take3 = await createAssessedRecording(user.id, angleTopic.id, {
      storyId: story.id,
      createdAt: t3,
      totalScore: 760,
    });
    const take4Pending = await createAssessedRecording(user.id, rehearsalTopic.id, {
      storyId: story.id,
      createdAt: t4,
      status: "pending",
    });

    // Unlinked and other-story recordings must be excluded.
    await createAssessedRecording(user.id, unrelatedTopic.id, { totalScore: 950 });
    await createAssessedRecording(user.id, unrelatedTopic.id, { storyId: otherStory.id, totalScore: 990 });

    const history = await getStoryTakeHistory(user.id, story.id);

    expect(history.takeCount).toBe(4);
    expect(history.scoredCount).toBe(3);
    expect(history.bestScore).toBe(810);
    expect(history.latestScore).toBe(760);
    expect(history.scoreProgression).toEqual([
      { recordingId: take1.id, score: 680, createdAt: t1 },
      { recordingId: take2.id, score: 810, createdAt: t2 },
      { recordingId: take3.id, score: 760, createdAt: t3 },
    ]);
    expect(
      history.takes.map((t) => ({
        id: t.id,
        angleLabel: t.angleLabel,
        isFreeRehearsal: t.isFreeRehearsal,
        assessmentStatus: t.assessmentStatus,
        totalScore: t.totalScore,
      })),
    ).toEqual([
      {
        id: take4Pending.id,
        angleLabel: "Free rehearsal",
        isFreeRehearsal: true,
        assessmentStatus: "pending",
        totalScore: null,
      },
      {
        id: take3.id,
        angleLabel: "Describe an architectural trade-off you made.",
        isFreeRehearsal: false,
        assessmentStatus: "done",
        totalScore: 760,
      },
      {
        id: take2.id,
        angleLabel: "Describe an architectural trade-off you made.",
        isFreeRehearsal: false,
        assessmentStatus: "done",
        totalScore: 810,
      },
      {
        id: take1.id,
        angleLabel: "Free rehearsal",
        isFreeRehearsal: true,
        assessmentStatus: "done",
        totalScore: 680,
      },
    ]);
  });

  it("isolates take history across users and handles invalid UUIDs cleanly", async () => {
    const owner = await createUser("owner@example.com");
    const other = await createUser("other@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about ownership.");
    const story = await createStory(owner.id, {
      title: "Private story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });
    await createAssessedRecording(owner.id, topic.id, { storyId: story.id, totalScore: 750 });

    expect(await getStoryTakeHistory(other.id, story.id)).toEqual({
      takes: [],
      takeCount: 0,
      scoredCount: 0,
      bestScore: null,
      latestScore: null,
      scoreProgression: [],
    });
    expect(await getStoryTakeHistory(owner.id, "not-a-uuid")).toEqual({
      takes: [],
      takeCount: 0,
      scoredCount: 0,
      bestScore: null,
      latestScore: null,
      scoreProgression: [],
    });
  });

  it("does not misclassify a custom topic starting with 'Free rehearsal: ' when storyId is null", async () => {
    const user = await createUser();
    const behavioural = await createCategory("behavioural", "Behavioural", "star");
    const story = await createStory(user.id, {
      title: "Billing migration",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });
    const customLookalike = await createCustomTopic(
      user.id,
      behavioural.id,
      "Free rehearsal: Tell me how you prioritise under pressure",
    );
    const take = await createAssessedRecording(user.id, customLookalike.id, {
      storyId: story.id,
      totalScore: 775,
    });

    const history = await getStoryTakeHistory(user.id, story.id);
    expect(history.takes).toHaveLength(1);
    expect(history.takes[0]).toMatchObject({
      id: take.id,
      isFreeRehearsal: false,
      angleLabel: "Free rehearsal: Tell me how you prioritise under pressure",
    });
  });

  it("returns fresh empty take history instances so mutating one does not affect subsequent calls", async () => {
    const user = await createUser();
    const first = await getStoryTakeHistory(user.id, "not-a-uuid");
    first.takes.push({
      id: "mutated",
      createdAt: new Date(),
      durationSeconds: 10,
      mimeType: "audio/webm",
      topicId: "t",
      topicText: "t",
      categoryName: "c",
      angleLabel: "a",
      isFreeRehearsal: false,
      assessmentStatus: "none",
      totalScore: null,
    });

    const second = await getStoryTakeHistory(user.id, "not-a-uuid");
    expect(second.takes).toEqual([]);
    expect(second).not.toBe(first);
  });
});

describe("getStoryBankCoverage", () => {
  it("returns all 10 core competencies when no Target Role is selected", async () => {
    const user = await createUser();
    const story = await createStory(user.id, {
      title: "Leading post-mortem improvements",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["failure", "ownership"],
      readiness: "ready",
    });

    const result = await getStoryBankCoverage(user.id);

    expect(result.selectedRole).toBeNull();
    expect(result.stories.map((s) => s.id)).toEqual([story.id]);
    expect(result.matrix.totalCount).toBe(10);
    expect(result.matrix.coveredCount).toBe(2);
    expect(result.matrix.gapCount).toBe(8);
    expect(result.matrix.rows.find((r) => r.competency.id === "failure")?.stories.map((s) => s.id)).toEqual([story.id]);
    expect(result.matrix.rows.find((r) => r.competency.id === "conflict")?.isGap).toBe(true);
  });

  it("filters coverage by a speaker's Target Role Brief with bar notes and zero-story gaps", async () => {
    const user = await createUser();
    const role = await createTargetRole(user.id, {
      title: "Staff Engineer",
      company: "Acme",
      seniorityLevel: "Staff",
      roleBrief: {
        seniorityLevel: "Staff",
        summary: "Own cross-team architecture and execution.",
        competencies: [
          { competencyId: "ownership", barNote: "Takes accountability for multi-team outcomes." },
          { competencyId: "ambiguity", barNote: "Turns unclear product bets into crisp roadmaps." },
          { competencyId: "conflict", barNote: "Resolves principal-level technical disagreements." },
        ],
      },
    });
    const matchingStory = await createStory(user.id, {
      title: "Zero-downtime database sharding",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["ownership", "technical_depth"],
      readiness: "ready",
    });

    const result = await getStoryBankCoverage(user.id, role.id);

    expect(result.selectedRole?.id).toBe(role.id);
    expect(result.targetRoles.map((r) => r.id)).toEqual([role.id]);
    expect(result.matrix.hasRoleBrief).toBe(true);
    expect(result.matrix.totalCount).toBe(3);
    expect(result.matrix.coveredCount).toBe(1);
    expect(result.matrix.gapCount).toBe(2);

    expect(result.matrix.rows[0]).toMatchObject({
      competency: { id: "ownership" },
      barNote: "Takes accountability for multi-team outcomes.",
      isGap: false,
    });
    expect(result.matrix.rows[0].stories.map((s) => s.id)).toEqual([matchingStory.id]);
    expect(result.matrix.rows[1]).toMatchObject({
      competency: { id: "ambiguity" },
      barNote: "Turns unclear product bets into crisp roadmaps.",
      stories: [],
      isGap: true,
    });
    expect(result.matrix.rows[2]).toMatchObject({
      competency: { id: "conflict" },
      barNote: "Resolves principal-level technical disagreements.",
      stories: [],
      isGap: true,
    });
  });

  it("ignores another user's Target Role ID and invalid UUIDs without leaking data", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");

    const bobsRole = await createTargetRole(bob.id, {
      title: "VP Engineering",
      roleBrief: {
        seniorityLevel: "VP",
        competencies: [{ competencyId: "leadership", barNote: "Secret VP bar note" }],
      },
    });
    await createStory(bob.id, {
      title: "Bob's private story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["leadership"],
      readiness: "ready",
    });

    const fromOtherRole = await getStoryBankCoverage(alice.id, bobsRole.id);
    expect(fromOtherRole.selectedRole).toBeNull();
    expect(fromOtherRole.targetRoles).toEqual([]);
    expect(fromOtherRole.stories).toEqual([]);
    expect(fromOtherRole.matrix.totalCount).toBe(10);
    expect(fromOtherRole.matrix.rows.every((r) => r.barNote === null && r.isGap)).toBe(true);

    const fromInvalidId = await getStoryBankCoverage(alice.id, "not-a-uuid");
    expect(fromInvalidId.selectedRole).toBeNull();
    expect(fromInvalidId.matrix.totalCount).toBe(10);
  });

  it("populates takeCount and bestScore on each story from the speaker's linked recordings", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you owned a risky rollout.");

    const rehearsedStory = await createStory(alice.id, {
      title: "Zero-downtime billing cutover",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["ownership"],
      readiness: "ready",
    });
    const unscoredStory = await createStory(alice.id, {
      title: "Mentoring a struggling teammate",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["growth"],
      readiness: "draft",
    });

    // Two done takes (best = 845) plus one pending take (still counts toward takeCount, not bestScore).
    await createAssessedRecording(alice.id, topic.id, { storyId: rehearsedStory.id, totalScore: 710 });
    await createAssessedRecording(alice.id, topic.id, { storyId: rehearsedStory.id, totalScore: 845 });
    await createAssessedRecording(alice.id, topic.id, { storyId: rehearsedStory.id, status: "pending" });
    // Unlinked recording and another user's recording must not affect counts or scores.
    await createAssessedRecording(alice.id, topic.id, { totalScore: 995 });
    await createAssessedRecording(bob.id, topic.id, { storyId: rehearsedStory.id, totalScore: 999 });

    // Unscored story has one unassessed recording.
    await createRecording(alice.id, topic.id, { storyId: unscoredStory.id });

    const result = await getStoryBankCoverage(alice.id);

    const ownershipStories = result.matrix.rows.find((r) => r.competency.id === "ownership")?.stories;
    expect(ownershipStories).toEqual([
      expect.objectContaining({ id: rehearsedStory.id, takeCount: 3, bestScore: 845 }),
    ]);

    const growthStories = result.matrix.rows.find((r) => r.competency.id === "growth")?.stories;
    expect(growthStories).toEqual([expect.objectContaining({ id: unscoredStory.id, takeCount: 1, bestScore: null })]);

    expect(result.stories.find((s) => s.id === rehearsedStory.id)).toMatchObject({ takeCount: 3, bestScore: 845 });
    expect(result.stories.find((s) => s.id === unscoredStory.id)).toMatchObject({ takeCount: 1, bestScore: null });
  });
});
