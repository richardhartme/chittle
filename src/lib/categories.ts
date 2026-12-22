import type { FrameworkId } from "@/lib/frameworks";

export type CategoryDefinition = {
  slug: string;
  name: string;
  framework: FrameworkId;
};

/** The four interview question categories, shared between seeding and landing page copy. */
export const INTERVIEW_CATEGORIES: readonly CategoryDefinition[] = [
  { slug: "behavioural", name: "Behavioural", framework: "star" },
  { slug: "intro-pitch", name: "Intro & Pitch", framework: "present_past_future" },
  { slug: "opinion-case", name: "Opinion / Case", framework: "prep" },
  { slug: "project-walkthrough", name: "Project / Technical Walkthrough", framework: "context_tradeoffs_outcome" },
];
