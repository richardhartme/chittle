import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

import * as schema from "@/db/schema";
import type { DimensionKey } from "@/lib/assessment/dimensions";
import type { AssessmentResult } from "@/lib/assessment/result";
import { SCORING_VERSION } from "@/lib/assessment/version";
import type { FrameworkId } from "@/lib/frameworks";

import { judgementFixture } from "./judgement";

/**
 * An in-process Postgres (PGlite) with the real migrations applied, so tests exercise the same SQL,
 * constraints and cascades as production without needing Docker. Each test file gets its own instance;
 * call `resetDb()` in `beforeEach` to start from empty tables.
 */
const client = new PGlite();
export const db = drizzle(client, { schema });

// A path, not a URL: in component tests jsdom replaces the global URL, which fileURLToPath rejects.
await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "../../drizzle") });

export async function resetDb(): Promise<void> {
  await client.exec("truncate table users, magic_links, categories restart identity cascade");
}

let counter = 0;
const unique = () => `${Date.now().toString(36)}-${counter++}`;

export async function createUser(email = `user-${unique()}@example.com`) {
  const [user] = await db.insert(schema.users).values({ email }).returning();
  return user;
}

export async function createCategory(slug = `cat-${unique()}`, name = slug, framework: FrameworkId = "prep") {
  const [category] = await db.insert(schema.categories).values({ slug, name, framework }).returning();
  return category;
}

export async function createTopic(
  categoryId: string,
  text = `Topic ${unique()}`,
  source: "predefined" | "generated" = "predefined",
) {
  const [topic] = await db.insert(schema.topics).values({ categoryId, text, source }).returning();
  return topic;
}

/** A custom topic: written by `userId` and private to them. */
export async function createCustomTopic(userId: string, categoryId: string, text = `Custom ${unique()}`) {
  const [topic] = await db.insert(schema.topics).values({ categoryId, text, source: "custom", userId }).returning();
  return topic;
}

export async function createRecording(
  userId: string,
  topicId: string,
  overrides: Partial<typeof schema.recordings.$inferInsert> = {},
) {
  const [recording] = await db
    .insert(schema.recordings)
    .values({
      userId,
      topicId,
      storageKey: `${userId}/${unique()}.webm`,
      mimeType: "video/webm",
      sizeBytes: 1000,
      durationSeconds: 60,
      ...overrides,
    })
    .returning();
  return recording;
}

export async function createStory(userId: string, overrides: Partial<typeof schema.stories.$inferInsert> = {}) {
  const [story] = await db
    .insert(schema.stories)
    .values({
      userId,
      title: `Story ${unique()}`,
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
      ...overrides,
    })
    .returning();
  return story;
}

/** The dimension scores `createAssessedRecording` gives by default, totalling 650. */
export const ASSESSED_SCORES: Record<DimensionKey, number> = {
  substance: 120,
  structure: 140,
  conciseness: 100,
  confidence: 70,
  pronunciation: 80,
  fillerRate: 80,
  pace: 60,
};

/**
 * A recording with an assessment. By default it's done under the current scoring version, with
 * `ASSESSED_SCORES`, a total of their sum, and a judgement listing `areasToImprove`. A null
 * `totalScore` gives a done assessment from before judging (scoring version 1: the measured scores,
 * no total). A pending or failed one has no scores.
 */
export async function createAssessedRecording(
  userId: string,
  topicId: string,
  {
    createdAt,
    storyId,
    status = "done",
    scores = ASSESSED_SCORES,
    totalScore = Object.values(scores).reduce((sum, score) => sum + score, 0),
    areasToImprove = ["Open with your point", "Cut the hedges"],
  }: {
    createdAt?: Date;
    storyId?: string | null;
    status?: schema.AssessmentStatus;
    scores?: Record<DimensionKey, number>;
    totalScore?: number | null;
    areasToImprove?: string[];
  } = {},
) {
  const recording = await createRecording(userId, topicId, {
    ...(createdAt ? { createdAt } : {}),
    ...(storyId !== undefined ? { storyId } : {}),
  });
  const at = createdAt ?? new Date();
  const done = status === "done";
  const judged = done && totalScore !== null;
  await db.insert(schema.assessments).values({
    recordingId: recording.id,
    status,
    startedAt: at,
    ...(status === "failed" && { error: "The assessment failed." }),
    ...(done && {
      completedAt: at,
      scoringVersion: 1,
      pronunciationScore: scores.pronunciation,
      fillerRateScore: scores.fillerRate,
      paceScore: scores.pace,
    }),
    ...(judged && {
      scoringVersion: SCORING_VERSION,
      totalScore,
      substanceScore: scores.substance,
      structureScore: scores.structure,
      concisenessScore: scores.conciseness,
      confidenceScore: scores.confidence,
      result: { judged: { ...judgementFixture(), areasToImprove } } as unknown as AssessmentResult,
    }),
  });
  return recording;
}

export async function createSpeakerProfile(userId: string, resumeText = "Staff engineer with 8 years of experience.") {
  const [profile] = await db.insert(schema.speakerProfiles).values({ userId, resumeText }).returning();
  return profile;
}

export async function createTargetRole(
  userId: string,
  overrides: Partial<typeof schema.targetRoles.$inferInsert> = {},
) {
  const [role] = await db
    .insert(schema.targetRoles)
    .values({
      userId,
      title: `Senior Engineer ${unique()}`,
      company: "Acme",
      seniorityLevel: "Senior",
      jobDescription: "Lead cross-team technical initiatives and mentor engineers.",
      roleBrief: null,
      ...overrides,
    })
    .returning();
  return role;
}
