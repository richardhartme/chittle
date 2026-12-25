import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { AssessmentResult } from "@/lib/assessment/result";
import type { CompetencyId } from "@/lib/competencies";
import { FRAMEWORK_IDS } from "@/lib/frameworks";
import type { RoleBrief } from "@/lib/roles/types";
import { STORY_READINESS_IDS } from "@/lib/stories/constants";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const llmProvider = pgEnum("llm_provider", ["anthropic", "openai"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  // Which saved AI provider (Anthropic or OpenAI) is active for this speaker's BYOK LLM features.
  llmProvider: llmProvider("llm_provider"),
  createdAt: createdAt(),
});

export const magicLinks = pgTable(
  "magic_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("magic_links_email_created_idx").on(t.email, t.createdAt)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const framework = pgEnum("framework", FRAMEWORK_IDS);

export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  // The answer structure its recordings are judged against (see src/lib/frameworks.ts).
  framework: framework("framework").notNull(),
});

// Predefined topics are shared by everyone. Generated topics are shared unless tied to a user (private
// role-tailored questions). Custom topics are written by one user and only they can see them.
export const topicSource = pgEnum("topic_source", ["predefined", "generated", "custom"]);

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    source: topicSource("source").notNull(),
    // The owner of a private topic (custom or role-tailored generated). Null for shared topics.
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    // Optional Target Role this private topic was generated for. Detaches cleanly if the role is deleted.
    targetRoleId: uuid("target_role_id").references(() => targetRoles.id, { onDelete: "set null" }),
    // Optional Story this private rehearsal topic belongs to. Detaches cleanly if the story is deleted.
    storyId: uuid("story_id").references(() => stories.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    // Shared topics are unique per category. Private topics may repeat, even for the same user.
    uniqueIndex("topics_category_text_unique")
      .on(t.categoryId, t.text)
      .where(sql`${t.userId} is null`),
    // Each speaker has at most one structural free-rehearsal topic per Story.
    uniqueIndex("topics_user_story_rehearsal_unique")
      .on(t.userId, t.storyId)
      .where(sql`${t.storyId} is not null`),
    index("topics_user_category_idx").on(t.userId, t.categoryId),
    index("topics_user_category_role_idx").on(t.userId, t.categoryId, t.targetRoleId),
    // Predefined topics are always shared; custom topics always have an owner; generated topics may be
    // either shared (user_id is null) or private role-tailored (user_id is not null). A target_role_id
    // is only ever allowed on a private user-owned topic, and a story_id is only ever allowed on a
    // private user-owned topic without a target_role_id.
    check(
      "topics_owner_matches_source",
      sql`(${t.source}::text <> 'predefined' or ${t.userId} is null) and (${t.source}::text <> 'custom' or ${t.userId} is not null) and (${t.targetRoleId} is null or ${t.userId} is not null) and (${t.storyId} is null or (${t.userId} is not null and ${t.targetRoleId} is null))`,
    ),
  ],
);

export const userSeenTopics = pgTable(
  "user_seen_topics",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.topicId] })],
);

export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "restrict" }),
    // Optional link to a Story in the speaker's Story Bank. Deleting the Story detaches its recordings.
    storyId: uuid("story_id").references(() => stories.id, { onDelete: "set null" }),
    // Optional link to a Target Role the speaker practised for. Deleting the Role detaches its recordings.
    targetRoleId: uuid("target_role_id").references(() => targetRoles.id, { onDelete: "set null" }),
    storageKey: text("storage_key").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("recordings_user_created_idx").on(t.userId, t.createdAt),
    index("recordings_story_created_idx").on(t.storyId, t.createdAt),
    index("recordings_user_target_role_idx").on(t.userId, t.targetRoleId),
  ],
);

export const provider = pgEnum("provider", ["deepgram", "anthropic", "openai"]);

export const providerKeys = pgTable(
  "provider_keys",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: provider("provider").notNull(),
    // AES-256-GCM ciphertext (see src/lib/crypto.ts), never the plain key.
    encryptedKey: text("encrypted_key").notNull(),
    keyHint: text("key_hint").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);

/** One word as Deepgram heard it, with its timing in seconds and how sure it was (0 to 1). */
export type TranscriptWord = {
  word: string;
  punctuated_word: string;
  start: number;
  end: number;
  confidence: number;
};

export const transcripts = pgTable("transcripts", {
  recordingId: uuid("recording_id")
    .primaryKey()
    .references(() => recordings.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  words: jsonb("words").$type<TranscriptWord[]>().notNull(),
  audioSeconds: doublePrecision("audio_seconds").notNull(),
  createdAt: createdAt(),
});

export const assessmentStatus = pgEnum("assessment_status", ["pending", "done", "failed"]);

export const assessments = pgTable("assessments", {
  recordingId: uuid("recording_id")
    .primaryKey()
    .references(() => recordings.id, { onDelete: "cascade" }),
  status: assessmentStatus("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  // A short message that's safe to show the speaker. Never contains a provider key.
  error: text("error"),
  // Null until the assessment is done. Scoring version 1 (measured dimensions only) left the judged
  // scores and the total null.
  scoringVersion: integer("scoring_version"),
  llmProvider: llmProvider("llm_provider"),
  llmModel: text("llm_model"),
  totalScore: integer("total_score"),
  substanceScore: integer("substance_score"),
  structureScore: integer("structure_score"),
  concisenessScore: integer("conciseness_score"),
  confidenceScore: integer("confidence_score"),
  pronunciationScore: integer("pronunciation_score"),
  fillerRateScore: integer("filler_rate_score"),
  paceScore: integer("pace_score"),
  result: jsonb("result").$type<AssessmentResult>(),
});

export const focusVote = pgEnum("focus_vote", ["up", "down"]);

/** A speaker's thumbs up or down on one of a recording's areas to improve, fed into later assessments. */
export const focusVotes = pgTable(
  "focus_votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    // The area-to-improve text as the assessment wrote it. Kept after a re-assess drops the area.
    area: text("area").notNull(),
    vote: focusVote("vote").notNull(),
    // When the vote was last cast, so changing a vote makes it recent again.
    createdAt: createdAt(),
  },
  (t) => [
    unique("focus_votes_recording_area_unique").on(t.recordingId, t.area),
    index("focus_votes_user_created_idx").on(t.userId, t.createdAt),
  ],
);

/**
 * The coaching observation across a speaker's recent assessments shown on their dashboard, regenerated
 * after each assessment so the dashboard never waits on Claude.
 */
export const progressInsights = pgTable("progress_insights", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const storyReadiness = pgEnum("story_readiness", STORY_READINESS_IDS);

/**
 * A reusable STAR story in a speaker's private Story Bank: one lightweight set of core S/T/A/R
 * bullet notes, shared-taxonomy competency tags, and a readiness status.
 */
export const stories = pgTable(
  "stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    situation: text("situation").notNull().default(""),
    task: text("task").notNull().default(""),
    action: text("action").notNull().default(""),
    result: text("result").notNull().default(""),
    competencies: jsonb("competencies")
      .$type<CompetencyId[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    readiness: storyReadiness("readiness").notNull().default("draft"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stories_user_updated_idx").on(t.userId, t.updatedAt)],
);

/** One reusable pasted-text / Markdown Resume / Background per speaker, private to their account. */
export const speakerProfiles = pgTable("speaker_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  resumeText: text("resume_text").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A specific job a speaker is preparing for, with an editable structured Role Brief. */
export const targetRoles = pgTable(
  "target_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    company: text("company"),
    seniorityLevel: text("seniority_level").notNull(),
    jobDescription: text("job_description").notNull(),
    roleBrief: jsonb("role_brief").$type<RoleBrief>(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("target_roles_user_updated_idx").on(t.userId, t.updatedAt)],
);

export type User = typeof users.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Topic = typeof topics.$inferSelect;
export type Recording = typeof recordings.$inferSelect;
export type Provider = (typeof provider.enumValues)[number];
export type LlmProvider = (typeof llmProvider.enumValues)[number];
export type Transcript = typeof transcripts.$inferSelect;
export type Assessment = typeof assessments.$inferSelect;
export type AssessmentStatus = (typeof assessmentStatus.enumValues)[number];
export type FocusVote = (typeof focusVote.enumValues)[number];
export type SpeakerProfile = typeof speakerProfiles.$inferSelect;
export type TargetRole = typeof targetRoles.$inferSelect;
export type Story = typeof stories.$inferSelect;
