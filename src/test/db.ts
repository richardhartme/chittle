import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

import * as schema from "@/db/schema";
import type { DimensionKey } from "@/lib/assessment/dimensions";
import type { Judgement } from "@/lib/assessment/judgement";
import { measure } from "@/lib/assessment/measure";
import type { AssessmentResult } from "@/lib/assessment/result";
import { scoreJudgement } from "@/lib/assessment/score";
import { SCORING_VERSION } from "@/lib/assessment/version";
import type { FrameworkId } from "@/lib/frameworks";

import { judgementFixture, wordsOf } from "./judgement";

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

const DEFAULT_TRANSCRIPT =
  "We shipped the checkout redesign on schedule after I split the work into two focused streams and cut non-essential scope.";

/**
 * Builds a structurally valid `AssessmentResult` through the real `measure()` and `scoreJudgement()`
 * helpers, with optional judgement or ideal-version overrides.
 */
export function assessmentResultFixture({
  transcript = DEFAULT_TRANSCRIPT,
  durationSeconds = 60,
  judgement: judgementOverrides = {},
  areasToImprove,
  idealVersion,
}: {
  transcript?: string;
  durationSeconds?: number;
  judgement?: Partial<Judgement>;
  areasToImprove?: string[];
  idealVersion?: Judgement["coachInsights"]["idealVersion"];
} = {}): AssessmentResult {
  const words = wordsOf(transcript);
  const measured = measure(words, durationSeconds);
  const base = judgementFixture(judgementOverrides);
  const judgement: Judgement = {
    ...base,
    ...(areasToImprove ? { areasToImprove } : {}),
    ...(idealVersion ? { coachInsights: { ...base.coachInsights, idealVersion } } : {}),
  };
  const { judged } = scoreJudgement({ judgement, measured, words, durationSeconds });
  return { measured, judged };
}

/**
 * A recording with an assessment. By default it's done under the current scoring version, with
 * `ASSESSED_SCORES`, a total of their sum, and a structurally valid `AssessmentResult` built via
 * `measure()` and `scoreJudgement()`. A null `totalScore` gives a done assessment from before
 * judging (scoring version 1: the measured scores, no total). A pending or failed one has no scores.
 */
export async function createAssessedRecording(
  userId: string,
  topicId: string,
  {
    createdAt,
    storyId,
    targetRoleId,
    status = "done",
    scores = ASSESSED_SCORES,
    totalScore = Object.values(scores).reduce((sum, score) => sum + score, 0),
    areasToImprove = ["Open with your point", "Cut the hedges"],
    judgement,
    idealVersion,
    transcript,
    error,
    llmProvider,
    llmModel,
  }: {
    createdAt?: Date;
    storyId?: string | null;
    targetRoleId?: string | null;
    status?: schema.AssessmentStatus;
    scores?: Record<DimensionKey, number>;
    totalScore?: number | null;
    areasToImprove?: string[];
    judgement?: Partial<Judgement>;
    idealVersion?: Judgement["coachInsights"]["idealVersion"];
    transcript?: string;
    error?: string;
    llmProvider?: schema.LlmProvider | null;
    llmModel?: string | null;
  } = {},
) {
  const recording = await createRecording(userId, topicId, {
    ...(createdAt ? { createdAt } : {}),
    ...(storyId !== undefined ? { storyId } : {}),
    ...(targetRoleId !== undefined ? { targetRoleId } : {}),
  });
  const at = createdAt ?? new Date();
  const done = status === "done";
  const judged = done && totalScore !== null;
  const result: AssessmentResult | undefined = judged
    ? assessmentResultFixture({ areasToImprove, judgement, idealVersion, transcript })
    : done
      ? { measured: measure(wordsOf(transcript ?? DEFAULT_TRANSCRIPT), 60) }
      : undefined;

  await db.insert(schema.assessments).values({
    recordingId: recording.id,
    status,
    startedAt: at,
    ...(status === "failed" && { error: error ?? "The assessment failed." }),
    ...(done && {
      completedAt: at,
      scoringVersion: 1,
      pronunciationScore: scores.pronunciation,
      fillerRateScore: scores.fillerRate,
      paceScore: scores.pace,
      ...(llmProvider !== undefined ? { llmProvider } : {}),
      ...(llmModel !== undefined ? { llmModel } : {}),
      result,
    }),
    ...(judged && {
      scoringVersion: SCORING_VERSION,
      totalScore,
      substanceScore: scores.substance,
      structureScore: scores.structure,
      concisenessScore: scores.conciseness,
      confidenceScore: scores.confidence,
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
