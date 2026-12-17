import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import type { FrameworkId } from "@/lib/frameworks";

import * as schema from "./schema";

export const seedCategories: { slug: string; name: string; framework: FrameworkId; topics: string[] }[] = [
  {
    slug: "behavioural",
    name: "Behavioural",
    framework: "star",
    topics: [
      "Tell me about a time you led a team through a difficult situation.",
      "Describe a time you took ownership of a problem outside your remit.",
      "Tell me about a time you disagreed with a colleague or manager and how you resolved it.",
      "Describe a significant mistake or failure and what you changed as a result.",
      "Tell me about a time you had to make a decision with incomplete or ambiguous information.",
      "Describe a time you delivered a critical piece of work under a tight deadline.",
      "Tell me about a time you influenced another team to change direction without formal authority.",
      "Describe a time you gave difficult feedback or mentored someone through a tough challenge.",
      "Tell me about a time you drove a measurable improvement for users or the business.",
      "Describe a time you had to push back on scope or reprioritise competing demands.",
    ],
  },
  {
    slug: "intro-pitch",
    name: "Intro & Pitch",
    framework: "present_past_future",
    topics: [
      "Tell me about yourself.",
      "Walk me through your background and what led you to apply for this role.",
      "Why are you looking to leave your current role, and what are you hoping to find next?",
      "Why this company, and why now?",
      "Give a two-minute pitch for why you are a strong fit for this role.",
      "What kind of team environment and problems bring out your best work?",
      "Where do you want to grow over the next two to three years?",
      "What is the thread that connects the different roles on your CV?",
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
      "Walk me through the most complex project or system you have owned end to end.",
      "Describe an architectural or design decision where you had to weigh difficult trade-offs.",
      "Walk me through a performance, reliability or scaling problem you diagnosed and fixed.",
      "Tell me about a migration or rewrite you led and how you managed risk during rollout.",
      "Walk me through a project whose requirements changed mid-flight and how you adapted the design.",
      "Describe a system or workflow you built that is still running today — what would you design differently now?",
      "Walk me through a cross-team technical or product initiative where alignment was the hardest part.",
      "Describe a deep investigation you carried out when the root cause was not obvious.",
    ],
  },
];

/** Idempotently upserts the four interview categories and their curated predefined questions. */
export async function seedCategoriesAndTopics<T extends PgQueryResultHKT>(
  db: PgDatabase<T, typeof schema>,
): Promise<void> {
  for (const { slug, name, framework, topics: texts } of seedCategories) {
    const [category] = await db
      .insert(schema.categories)
      .values({ slug, name, framework })
      .onConflictDoUpdate({ target: schema.categories.slug, set: { name, framework } })
      .returning();

    await db
      .insert(schema.topics)
      .values(texts.map((text) => ({ categoryId: category.id, text, source: "predefined" as const })))
      .onConflictDoNothing();
  }
}
