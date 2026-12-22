import { and, eq, notExists, notInArray } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import type { FrameworkId } from "@/lib/frameworks";

import * as schema from "./schema";

export const seedCategories: { slug: string; name: string; framework: FrameworkId; topics: string[] }[] = [
  {
    slug: "behavioural",
    name: "Behavioural",
    framework: "star",
    topics: [
      "Leading a team through a difficult situation",
      "Taking ownership of a problem outside your remit",
      "Resolving a disagreement with a colleague or manager",
      "A significant mistake or failure and what you changed as a result",
      "Making a decision with incomplete or ambiguous information",
      "Delivering a critical piece of work under a tight deadline",
      "Influencing another team to change direction without formal authority",
      "Giving difficult feedback or mentoring someone through a tough challenge",
      "Driving a measurable improvement for users or the business",
      "Pushing back on scope or reprioritising competing demands",
    ],
  },
  {
    slug: "intro-pitch",
    name: "Intro & Pitch",
    framework: "present_past_future",
    topics: [
      "Introduce yourself and your current focus",
      "Your background and what led you to apply for this role",
      "Why you are looking to leave your current role and what you want next",
      "Why this company, and why now?",
      "A two-minute pitch for why you are a strong fit for this role",
      "The team environment and problems that bring out your best work",
      "Where you want to grow over the next two to three years",
      "The thread connecting the different roles on your CV",
    ],
  },
  {
    slug: "opinion-case",
    name: "Opinion / Case",
    framework: "prep",
    topics: [
      "How do you decide when to invest in paying down technical or operational debt versus shipping new features?",
      "Should small teams default to buying off-the-shelf tools or building in-house?",
      "How would you prioritise three urgent requests from different stakeholders when you can only deliver one this quarter?",
      "What makes a great code review, design review or decision document?",
      "When should a team optimise for speed of experimentation over long-term reliability?",
      "How would you measure whether a newly launched feature is actually succeeding?",
      "What is an industry best practice you think is overrated, and why?",
      "If you joined a new team and inherited a struggling project, how would you approach your first thirty days?",
    ],
  },
  {
    slug: "project-walkthrough",
    name: "Project / Technical Walkthrough",
    framework: "context_tradeoffs_outcome",
    topics: [
      "The most complex project or system you have owned end to end",
      "An architectural or design decision with difficult trade-offs",
      "A performance, reliability or scaling problem you diagnosed and fixed",
      "A migration or rewrite you led and how you managed rollout risk",
      "A project whose requirements changed mid-flight and how you adapted",
      "A system or workflow you built that is still running — and what you would change now",
      "A cross-team technical or product initiative where alignment was the hardest part",
      "A deep investigation where the root cause was not obvious",
    ],
  },
];

/**
 * Idempotently upserts the four interview categories and their curated predefined questions,
 * pruning obsolete predefined questions that have no recordings attached.
 */
export async function seedCategoriesAndTopics<T extends PgQueryResultHKT>(
  db: PgDatabase<T, typeof schema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const { slug, name, framework, topics: texts } of seedCategories) {
      const [category] = await tx
        .insert(schema.categories)
        .values({ slug, name, framework })
        .onConflictDoUpdate({ target: schema.categories.slug, set: { name, framework } })
        .returning();

      await tx
        .delete(schema.topics)
        .where(
          and(
            eq(schema.topics.categoryId, category.id),
            eq(schema.topics.source, "predefined"),
            notInArray(schema.topics.text, texts),
            notExists(
              tx
                .select({ id: schema.recordings.id })
                .from(schema.recordings)
                .where(eq(schema.recordings.topicId, schema.topics.id)),
            ),
          ),
        );

      await tx
        .insert(schema.topics)
        .values(texts.map((text) => ({ categoryId: category.id, text, source: "predefined" as const })))
        .onConflictDoNothing();
    }
  });
}
