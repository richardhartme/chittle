import { and, asc, desc, eq, isNull, notExists, or, type SQL, sql } from "drizzle-orm";

import { db } from "@/db";
import { categories, topics, userSeenTopics, type Category, type TargetRole, type Topic } from "@/db/schema";
import { isUuid } from "@/lib/forms";
import type { LlmCredentials } from "@/lib/llm";
import { customTopicText, type TopicSummary } from "@/lib/practice";
import { getActiveLlmProviderKey } from "@/lib/provider-keys";
import { checkRateLimit, RateLimitError } from "@/lib/rate-limit";
import { getSpeakerProfile } from "@/lib/roles";

import { canGenerateTopics, generateRoleTopics, generateTopics } from "./generate";

const SHARED_GENERATION_LIMIT = 1;
const SHARED_GENERATION_WINDOW_MS = 5 * 60 * 1000;
const MAX_LISTED_TOPICS = 200;

export type NextTopicResult =
  | { status: "ok"; topic: Topic }
  | { status: "category_not_found" }
  | { status: "target_role_not_found" }
  | { status: "exhausted" };

/** Shared topics, and the custom topics this user wrote. Other users' custom topics are never visible. */
const visibleTo = (userId: string) => or(isNull(topics.userId), eq(topics.userId, userId));

/** Single-flight deduplication for concurrent role-tailored generation requests per (user, category, role). */
const inFlightRoleGeneration = new Map<string, Promise<number>>();

async function pickUnseen(userId: string, categoryId: string): Promise<Topic | undefined> {
  const [topic] = await db
    .select()
    .from(topics)
    .where(
      and(
        eq(topics.categoryId, categoryId),
        // Only shared topics are served at random.
        isNull(topics.userId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(userSeenTopics)
            .where(and(eq(userSeenTopics.topicId, topics.id), eq(userSeenTopics.userId, userId))),
        ),
      ),
    )
    // Predefined topics first, then random within each group.
    .orderBy(sql`${topics.source} = 'predefined' desc`, sql`random()`)
    .limit(1);
  return topic;
}

async function pickUnseenForRole(userId: string, categoryId: string, targetRoleId: string): Promise<Topic | undefined> {
  const [topic] = await db
    .select()
    .from(topics)
    .where(
      and(
        eq(topics.categoryId, categoryId),
        eq(topics.userId, userId),
        eq(topics.targetRoleId, targetRoleId),
        eq(topics.source, "generated"),
        notExists(
          db
            .select({ one: sql`1` })
            .from(userSeenTopics)
            .where(and(eq(userSeenTopics.topicId, topics.id), eq(userSeenTopics.userId, userId))),
        ),
      ),
    )
    .orderBy(sql`random()`)
    .limit(1);
  return topic;
}

async function pickOrGenerateShared(userId: string, category: Category): Promise<Topic | undefined> {
  const existing = await pickUnseen(userId, category.id);
  if (existing) return existing;
  if (!canGenerateTopics()) return undefined;

  const limit = checkRateLimit({
    key: `topic-gen:category:${category.id}`,
    limit: SHARED_GENERATION_LIMIT,
    windowMs: SHARED_GENERATION_WINDOW_MS,
  });
  if (!limit.allowed) {
    throw new RateLimitError(limit, "Too many topics generated for this category recently. Try again shortly.");
  }

  if ((await generateTopics(category)) > 0) return pickUnseen(userId, category.id);
  return undefined;
}

function generateRoleTopicsCoalesced(
  userId: string,
  category: Category,
  targetRole: TargetRole,
  llm: LlmCredentials,
): Promise<number> {
  const key = `${userId}:${category.id}:${targetRole.id}`;
  const existing = inFlightRoleGeneration.get(key);
  if (existing) return existing;

  const task = (async () => {
    // Re-check in case another concurrent request already populated unseen topics while we fetched keys.
    if (await pickUnseenForRole(userId, category.id, targetRole.id)) return 1;
    const profile = await getSpeakerProfile(userId);
    return generateRoleTopics(userId, category, targetRole, profile, llm);
  })().finally(() => {
    inFlightRoleGeneration.delete(key);
  });

  inFlightRoleGeneration.set(key, task);
  return task;
}

/**
 * Returns a topic in the category that the user hasn't seen yet and marks it as seen.
 * When a Target Role is supplied and the speaker has saved an AI provider key (Anthropic or
 * OpenAI, ADR 0002), serves (or generates) a private role-tailored topic for that speaker;
 * otherwise falls back to unseen shared topics (predefined first, generating more shared topics
 * once they run out).
 */
export async function nextTopic(
  userId: string,
  categorySlug: string,
  targetRole?: TargetRole,
): Promise<NextTopicResult> {
  if (targetRole && targetRole.userId !== userId) {
    return { status: "target_role_not_found" };
  }

  const [category] = await db.select().from(categories).where(eq(categories.slug, categorySlug));
  if (!category) return { status: "category_not_found" };

  let topic: Topic | undefined;
  if (targetRole) {
    topic = await pickUnseenForRole(userId, category.id, targetRole.id);
    if (!topic) {
      // Strictly BYOK (ADR 0002): private Role Brief / Resume context is only sent under the speaker's active AI provider key.
      const keyResult = await getActiveLlmProviderKey(userId);
      if (keyResult.status === "ok") {
        if (
          (await generateRoleTopicsCoalesced(userId, category, targetRole, {
            provider: keyResult.provider,
            key: keyResult.key,
          })) > 0
        ) {
          topic = await pickUnseenForRole(userId, category.id, targetRole.id);
        }
      } else {
        topic = await pickOrGenerateShared(userId, category);
      }
    }
  } else {
    topic = await pickOrGenerateShared(userId, category);
  }
  if (!topic) return { status: "exhausted" };

  await db.insert(userSeenTopics).values({ userId, topicId: topic.id }).onConflictDoNothing();
  return { status: "ok", topic };
}

/**
 * The topics in the category the user can choose from: the shared ones sorted by text, and the user's
 * own custom topics, newest first. Returns null if the category doesn't exist.
 */
export async function categoryTopics(
  userId: string,
  categorySlug: string,
): Promise<{ topics: TopicSummary[]; customTopics: TopicSummary[] } | null> {
  const [category] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, categorySlug));
  if (!category) return null;

  const inCategory = (owner: SQL | undefined) =>
    db
      .select({ id: topics.id, text: topics.text })
      .from(topics)
      .where(and(eq(topics.categoryId, category.id), owner));

  const [shared, custom] = await Promise.all([
    inCategory(isNull(topics.userId)).orderBy(asc(topics.text)).limit(MAX_LISTED_TOPICS),
    inCategory(and(eq(topics.userId, userId), eq(topics.source, "custom"), isNull(topics.storyId)))
      .orderBy(desc(topics.createdAt))
      .limit(MAX_LISTED_TOPICS),
  ]);
  return { topics: shared, customTopics: custom };
}

/** Returns a specific topic in the category and marks it as seen, so it isn't served again as new. */
export async function chooseTopic(userId: string, categorySlug: string, topicId: string): Promise<Topic | null> {
  if (!isUuid(topicId)) return null;

  const [row] = await db
    .select({ topic: topics })
    .from(topics)
    .innerJoin(categories, eq(categories.id, topics.categoryId))
    .where(and(eq(topics.id, topicId), eq(categories.slug, categorySlug), visibleTo(userId)));
  if (!row) return null;

  await db.insert(userSeenTopics).values({ userId, topicId }).onConflictDoNothing();
  return row.topic;
}

/** Saves a custom topic the user wrote, in the category. Returns null if the category is unknown. */
export async function createCustomTopic(userId: string, categorySlug: string, text: string): Promise<Topic | null> {
  const validatedText = customTopicText.parse(text);
  const [category] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, categorySlug));
  if (!category) return null;

  const [topic] = await db
    .insert(topics)
    .values({ categoryId: category.id, text: validatedText, source: "custom", userId })
    .returning();
  return topic;
}

/** A topic the user can see, with its category's slug, or null if it's unknown or another user's. */
export async function findTopic(
  userId: string,
  topicId: string,
): Promise<(TopicSummary & { category: string }) | null> {
  if (!isUuid(topicId)) return null;

  const [row] = await db
    .select({ id: topics.id, text: topics.text, category: categories.slug })
    .from(topics)
    .innerJoin(categories, eq(categories.id, topics.categoryId))
    .where(and(eq(topics.id, topicId), visibleTo(userId)));
  return row ?? null;
}
