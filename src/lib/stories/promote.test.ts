import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { recordings, stories, targetRoles, transcripts } from "@/db/schema";
import { isCompetencyId } from "@/lib/competencies";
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

import { buildStoryDraftFromRecording, prepareStoryDraft, promoteRecordingToStory } from "./promote";

import { getStoryTakeHistory } from "./index";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));

beforeEach(async () => {
  await resetDb();
});

describe("buildStoryDraftFromRecording", () => {
  it("derives title, S/T/A/R bullets from STAR idealVersion, and valid shared-taxonomy competencies", () => {
    const draft = buildStoryDraftFromRecording({
      topic: "Tell me about a time you resolved a technical disagreement between two teams.",
      idealVersion: [
        { step: "Situation", text: "Payments and checkout disagreed on event schema ownership before peak season." },
        { step: "Task", text: "I had to align both teams within a week so the Q4 launch stayed on schedule." },
        {
          step: "Action",
          text: "I ran a trade-off review comparing latency and migration cost. Then I drafted a shared ADR.",
        },
        { step: "Result", text: "We shipped on time and cut checkout errors by 40%." },
      ],
      transcript: "Fallback transcript that should not override idealVersion.",
      targetRoleCompetencies: [],
    });

    expect(draft.title).toBe("Resolved a technical disagreement between two teams");
    expect(draft.situation).toContain("Payments and checkout disagreed on event schema ownership");
    expect(draft.task).toContain("align both teams within a week");
    expect(draft.action).toContain("ran a trade-off review");
    expect(draft.action).toContain("drafted a shared ADR");
    expect(draft.result).toContain("cut checkout errors by 40%");
    expect(draft.readiness).toBe("draft");
    expect(draft.competencies.length).toBeGreaterThan(0);
    expect(draft.competencies.every((id) => isCompetencyId(id))).toBe(true);
    expect(draft.competencies).toContain("conflict");
  });

  it("maps non-STAR framework idealVersion steps into S/T/A/R bullets", () => {
    const draft = buildStoryDraftFromRecording({
      topic: "Walk me through a complex system you migrated.",
      idealVersion: [
        { step: "Context", text: "Our monolith database hit 95% CPU during morning traffic." },
        { step: "Trade-offs", text: "We weighed vertical scaling against sharding by tenant." },
        { step: "Execution", text: "I built dual-write workers and migrated traffic in five waves." },
        { step: "Outcome", text: "P95 latency dropped from 900ms to 120ms with zero downtime." },
      ],
      transcript: null,
      targetRoleCompetencies: [],
    });

    expect(draft.title).toBe("A complex system you migrated");
    expect(draft.situation).toContain("monolith database hit 95% CPU");
    expect(draft.task).toContain("vertical scaling against sharding");
    expect(draft.action).toContain("dual-write workers");
    expect(draft.result).toContain("P95 latency dropped from 900ms to 120ms");
    expect(draft.competencies).toContain("technical_depth");
  });

  it("falls back to splitting the transcript when no idealVersion exists", () => {
    const draft = buildStoryDraftFromRecording({
      topic: "Describe a time you missed a deadline.",
      idealVersion: null,
      transcript:
        "Last winter our mobile release slipped by two weeks. I owned the rollout plan for the checkout rewrite. I cut non-essential telemetry, paired with QA on regressions, and shipped a phased beta. We launched four days later and introduced a weekly risk check that prevented future slips.",
      targetRoleCompetencies: [],
    });

    expect(draft.title).toBe("Missed a deadline");
    expect(draft.situation).toContain("mobile release slipped");
    expect(draft.task).toContain("owned the rollout plan");
    expect(draft.action).toContain("cut non-essential telemetry");
    expect(draft.result).toContain("weekly risk check");
    expect(draft.competencies.every((id) => isCompetencyId(id))).toBe(true);
    expect(draft.competencies.length).toBeGreaterThan(0);
  });

  it("falls back to target role competencies when text has no obvious keyword matches", () => {
    const draft = buildStoryDraftFromRecording({
      topic: "Share a memorable Tuesday",
      idealVersion: null,
      transcript: null,
      targetRoleCompetencies: ["ambiguity", "growth"],
    });

    expect(draft.title).toBe("Share a memorable Tuesday");
    expect(draft.situation).toBe("");
    expect(draft.task).toBe("");
    expect(draft.action).toBe("");
    expect(draft.result).toBe("");
    expect(draft.competencies).toEqual(["ambiguity"]);
  });

  it("falls back to transcript when idealVersion contains only blank strings", () => {
    const draft = buildStoryDraftFromRecording({
      topic: "Describe a time you recovered from an outage.",
      idealVersion: [
        { step: "Situation", text: "   " },
        { step: "Task", text: "" },
        { step: "Action", text: "\n\t" },
        { step: "Result", text: "  " },
      ],
      transcript:
        "Checkout went down during morning traffic. I led the incident response to restore service. I reverted the broken cache rollout and added circuit breakers. Availability recovered to 99.99% within ten minutes.",
      targetRoleCompetencies: [],
    });

    expect(draft.situation).toContain("Checkout went down");
    expect(draft.task).toContain("led the incident response");
    expect(draft.action).toContain("reverted the broken cache rollout");
    expect(draft.result).toContain("Availability recovered");
  });
});

describe("prepareStoryDraft", () => {
  it("builds a pre-filled draft from an assessed unlinked recording's idealVersion", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you mentored a struggling teammate.");
    const rec = await createAssessedRecording(user.id, topic.id, {
      idealVersion: [
        { step: "Situation", text: "A junior engineer was blocked on debugging production alerts." },
        { step: "Task", text: "I wanted them to own on-call triage independently within a month." },
        { step: "Action", text: "I paired weekly and wrote a runbook together with candid feedback." },
        { step: "Result", text: "They resolved three incidents solo and later mentored new hires." },
      ],
    });

    const result = await prepareStoryDraft(user.id, rec.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.draft.title).toBe("Mentored a struggling teammate");
    expect(result.draft.situation).toContain("junior engineer was blocked");
    expect(result.draft.task).toContain("own on-call triage");
    expect(result.draft.action).toContain("paired weekly");
    expect(result.draft.result).toContain("resolved three incidents solo");
    expect(result.draft.competencies).toContain("growth");
    expect(result.draft.competencies.every((id) => isCompetencyId(id))).toBe(true);
  });

  it("falls back to transcript and target role brief when the recording is not yet assessed", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about an ambiguous decision.");
    const [role] = await db
      .insert(targetRoles)
      .values({
        userId: user.id,
        title: "Staff Engineer",
        seniorityLevel: "Staff",
        jobDescription: "Lead cross-org technical strategy.",
        roleBrief: {
          seniorityLevel: "Staff",
          competencies: [{ competencyId: "ambiguity", barNote: "Makes crisp calls with incomplete data." }],
        },
      })
      .returning();
    const rec = await createRecording(user.id, topic.id, { targetRoleId: role.id });
    await db.insert(transcripts).values({
      recordingId: rec.id,
      text: "Requirements were unclear across three regions. I had to choose a pricing model quickly. I interviewed ten customers and ran a small experiment. Conversion rose 12 percent in month one.",
      words: [],
      audioSeconds: 60,
    });

    const result = await prepareStoryDraft(user.id, rec.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.draft.situation).toContain("Requirements were unclear");
    expect(result.draft.result).toContain("Conversion rose 12 percent");
    expect(result.draft.competencies.every((id) => isCompetencyId(id))).toBe(true);
    expect(result.draft.competencies.length).toBeGreaterThan(0);
  });

  it("returns already_linked when the recording is already linked to a story", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const story = await createStory(user.id, { title: "Existing story" });
    const rec = await createRecording(user.id, topic.id, { storyId: story.id });

    expect(await prepareStoryDraft(user.id, rec.id)).toEqual({ ok: false, reason: "already_linked" });
  });

  it("returns not_found for missing, invalid, or another user's recording", async () => {
    const owner = await createUser("owner@example.com");
    const other = await createUser("other@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const rec = await createRecording(owner.id, topic.id);

    expect(await prepareStoryDraft(other.id, rec.id)).toEqual({ ok: false, reason: "not_found" });
    expect(await prepareStoryDraft(owner.id, "not-a-uuid")).toEqual({ ok: false, reason: "not_found" });
    expect(await prepareStoryDraft(owner.id, "11111111-1111-4111-8111-111111111111")).toEqual({
      ok: false,
      reason: "not_found",
    });
  });
});

describe("promoteRecordingToStory", () => {
  it("creates the story, links the recording, and makes the take appear on the story's take history", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you resolved conflict.");
    const rec = await createAssessedRecording(user.id, topic.id, { totalScore: 810 });

    const outcome = await promoteRecordingToStory(user.id, rec.id, {
      title: "Aligned payments and checkout on schema ownership",
      situation: "- Disagreement before peak season",
      task: "- Align teams in one week",
      action: "- Facilitated trade-off review and wrote ADR",
      result: "- Shipped on time, cut errors 40%",
      competencies: ["conflict", "ownership"],
      readiness: "practising",
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    const [updatedRec] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(updatedRec.storyId).toBe(outcome.story.id);

    const history = await getStoryTakeHistory(user.id, outcome.story.id);
    expect(history.takeCount).toBe(1);
    expect(history.takes[0].id).toBe(rec.id);
    expect(history.bestScore).toBe(810);
  });

  it("refuses to promote another user's recording and creates no story", async () => {
    const owner = await createUser("owner@example.com");
    const attacker = await createUser("attacker@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const rec = await createRecording(owner.id, topic.id);

    const outcome = await promoteRecordingToStory(attacker.id, rec.id, {
      title: "Hijacked story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["ownership"],
      readiness: "draft",
    });

    expect(outcome).toEqual({ ok: false, reason: "not_found" });
    expect(await db.select().from(stories)).toHaveLength(0);
    const [untouched] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(untouched.storyId).toBeNull();
  });

  it("refuses to promote an already-linked recording without creating a duplicate story", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a project.");
    const existing = await createStory(user.id, { title: "Already linked" });
    const rec = await createRecording(user.id, topic.id, { storyId: existing.id });

    const outcome = await promoteRecordingToStory(user.id, rec.id, {
      title: "Duplicate story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["ownership"],
      readiness: "draft",
    });

    expect(outcome).toEqual({ ok: false, reason: "already_linked" });
    const allStories = await db.select().from(stories).where(eq(stories.userId, user.id));
    expect(allStories).toHaveLength(1);
    expect(allStories[0].id).toBe(existing.id);
  });

  it("serialises concurrent promotions so only one succeeds and no orphan stories are left behind", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a time you owned an incident.");
    const rec = await createRecording(user.id, topic.id);

    const outcomes = await Promise.all([
      promoteRecordingToStory(user.id, rec.id, {
        title: "First promotion",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: ["ownership"],
        readiness: "draft",
      }),
      promoteRecordingToStory(user.id, rec.id, {
        title: "Second promotion",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: ["ownership"],
        readiness: "draft",
      }),
    ]);

    const succeeded = outcomes.filter((o) => o.ok);
    const rejected = outcomes.filter((o) => !o.ok);
    expect(succeeded).toHaveLength(1);
    expect(rejected).toEqual([{ ok: false, reason: "already_linked" }]);

    const allStories = await db.select().from(stories).where(eq(stories.userId, user.id));
    expect(allStories).toHaveLength(1);
    expect(allStories[0].id).toBe(succeeded[0].story.id);

    const [linkedRec] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(linkedRec.storyId).toBe(succeeded[0].story.id);
  });
});
