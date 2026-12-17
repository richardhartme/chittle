import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";

import { FRAMEWORKS, FRAMEWORK_IDS } from "@/lib/frameworks";

import * as schema from "./schema";
import { seedCategories, seedCategoriesAndTopics } from "./seed-data";

const migrations = fileURLToPath(new URL("../../drizzle/", import.meta.url));

// Booted at module load, like src/test/db.ts, so PGlite's start-up (seconds on a busy CI runner) isn't
// counted against the test's timeout.
const client = await PGlite.create();

const applied = new WeakMap<PGlite, number>();

/** Applies the next migrations in order, up to and including `lastTag` (or all remaining if omitted). */
async function migrateTo(client: PGlite, lastTag?: string) {
  const journal = JSON.parse(await readFile(`${migrations}meta/_journal.json`, "utf8")) as {
    entries: { tag: string }[];
  };
  for (const [index, { tag }] of journal.entries.entries()) {
    if (index < (applied.get(client) ?? 0)) continue;
    applied.set(client, index + 1);
    const sql = await readFile(`${migrations}${tag}.sql`, "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim()) await client.exec(statement);
    }
    if (tag === lastTag) return;
  }
  if (lastTag) throw new Error(`No migration tagged ${lastTag}`);
}

describe("interview frameworks and clean-slate pivot", () => {
  it("defines the four interview frameworks and their ordered steps", () => {
    expect(FRAMEWORK_IDS).toEqual(["star", "present_past_future", "prep", "context_tradeoffs_outcome"]);

    expect(FRAMEWORKS.star.steps.map((s) => s.label)).toEqual(["Situation", "Task", "Action", "Result"]);
    expect(FRAMEWORKS.present_past_future.steps.map((s) => s.label)).toEqual([
      "Present",
      "Past",
      "Future / Why this role",
    ]);
    expect(FRAMEWORKS.prep.steps.map((s) => s.label)).toEqual(["Point", "Reason", "Example", "Point restated"]);
    expect(FRAMEWORKS.context_tradeoffs_outcome.steps.map((s) => s.label)).toEqual([
      "Context",
      "Trade-offs",
      "Execution",
      "Outcome",
    ]);
  });

  it("maps the four interview categories to their frameworks in seed data, with curated questions", () => {
    expect(Object.fromEntries(seedCategories.map((c) => [c.name, c.framework]))).toEqual({
      Behavioural: "star",
      "Intro & Pitch": "present_past_future",
      "Opinion / Case": "prep",
      "Project / Technical Walkthrough": "context_tradeoffs_outcome",
    });

    for (const category of seedCategories) {
      expect(category.topics.length).toBeGreaterThanOrEqual(6);
      expect(new Set(category.topics).size).toBe(category.topics.length);
    }

    const behavioural = seedCategories.find((c) => c.slug === "behavioural");
    expect(behavioural?.topics).toContain("Tell me about a time you led a team through a difficult situation.");
  });

  it("backfills legacy categories in 0005, then wipes legacy data and swaps the framework enum in 0009", async () => {
    await migrateTo(client, "0004_assessments");
    for (const slug of ["interview", "opinion", "everyday", "storytelling", "work", "made-up"]) {
      await client.query("insert into categories (slug, name) values ($1, $1)", [slug]);
    }

    await migrateTo(client, "0005_category_frameworks");

    const { rows: backfilled } = await client.query<{ slug: string; framework: string }>(
      "select slug, framework from categories",
    );
    expect(Object.fromEntries(backfilled.map((r) => [r.slug, r.framework]))).toEqual({
      interview: "star",
      opinion: "prep",
      everyday: "prep",
      storytelling: "story_arc",
      work: "what_so_what_now_what",
      "made-up": "prep",
    });

    // Advance to 0008 and populate every legacy speaking table plus user/provider_keys that must survive.
    await migrateTo(client, "0008_custom_topics");
    const {
      rows: [user],
    } = await client.query<{ id: string }>("insert into users (email) values ('speaker@example.com') returning id");
    await client.query(
      "insert into provider_keys (user_id, provider, encrypted_key, key_hint) values ($1, 'anthropic', 'enc', 'sk-...1234')",
      [user.id],
    );
    const {
      rows: [legacyCategory],
    } = await client.query<{ id: string }>("select id from categories where slug = 'storytelling'");
    const {
      rows: [topic],
    } = await client.query<{ id: string }>(
      "insert into topics (category_id, text, source) values ($1, 'Tell a story.', 'predefined') returning id",
      [legacyCategory.id],
    );
    await client.query("insert into user_seen_topics (user_id, topic_id) values ($1, $2)", [user.id, topic.id]);
    const {
      rows: [recording],
    } = await client.query<{ id: string }>(
      "insert into recordings (user_id, topic_id, storage_key, mime_type, size_bytes, duration_seconds) values ($1, $2, 'k', 'audio/webm', 100, 30) returning id",
      [user.id, topic.id],
    );
    await client.query(
      "insert into transcripts (recording_id, text, words, audio_seconds) values ($1, 'Hello', '[]'::jsonb, 30)",
      [recording.id],
    );
    await client.query("insert into assessments (recording_id, status, started_at) values ($1, 'done', now())", [
      recording.id,
    ]);
    await client.query(
      "insert into focus_votes (user_id, recording_id, area, vote) values ($1, $2, 'Slow down', 'up')",
      [user.id, recording.id],
    );
    await client.query("insert into progress_insights (user_id, text) values ($1, 'Old general-speaking insight.')", [
      user.id,
    ]);

    // Apply clean-slate interview pivot migration.
    await migrateTo(client, "0009_interview_pivot");

    // Legacy general-speaking data is completely wiped.
    for (const table of [
      "focus_votes",
      "assessments",
      "transcripts",
      "recordings",
      "progress_insights",
      "user_seen_topics",
      "topics",
      "categories",
    ]) {
      const {
        rows: [{ count }],
      } = await client.query<{ count: string }>(`select count(*) from ${table}`);
      expect(Number(count), `${table} should be empty after clean-slate migration`).toBe(0);
    }

    // Account & BYOK provider keys survive.
    const {
      rows: [{ count: userCount }],
    } = await client.query<{ count: string }>("select count(*) from users");
    const {
      rows: [{ count: keyCount }],
    } = await client.query<{ count: string }>("select count(*) from provider_keys");
    expect(Number(userCount)).toBe(1);
    expect(Number(keyCount)).toBe(1);

    // Legacy enum values are rejected.
    await expect(
      client.query("insert into categories (slug, name, framework) values ('old', 'Old', 'story_arc')"),
    ).rejects.toThrow();
    await expect(
      client.query("insert into categories (slug, name, framework) values ('old2', 'Old2', 'what_so_what_now_what')"),
    ).rejects.toThrow();

    // Advance to the latest migration before running the current schema's seed helper.
    await migrateTo(client);

    // Seeding populates the four interview categories and curated predefined topics, idempotently.
    const db = drizzle(client, { schema });
    await seedCategoriesAndTopics(db);
    await seedCategoriesAndTopics(db);

    const seededCategories = await db.select().from(schema.categories);
    const seededTopics = await db.select().from(schema.topics);
    const expectedTopicCount = seedCategories.reduce((sum, c) => sum + c.topics.length, 0);

    expect(seededCategories).toHaveLength(4);
    expect(seededTopics).toHaveLength(expectedTopicCount);
  });
});
