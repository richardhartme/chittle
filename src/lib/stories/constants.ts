import { z } from "zod";

import { COMPETENCY_IDS, type CompetencyId } from "@/lib/competencies";
import { CUSTOM_TOPIC_LENGTH } from "@/lib/practice";

export const STORY_READINESS_IDS = ["draft", "practising", "ready"] as const;

export type StoryReadiness = (typeof STORY_READINESS_IDS)[number];

export const STORY_READINESS_LABELS: Record<StoryReadiness, string> = {
  draft: "Draft",
  practising: "Practising",
  ready: "Interview-ready",
};

export const STORY_LIMITS = {
  title: 160,
  note: 4000,
} as const;

const FREE_REHEARSAL_PREFIX = "Free rehearsal: ";

/** Formats the private custom topic text used when rehearsing a Story directly. */
export function freeRehearsalTopicText(storyTitle: string): string {
  return `${FREE_REHEARSAL_PREFIX}${storyTitle.trim()}`.slice(0, CUSTOM_TOPIC_LENGTH.max);
}

/** Whether a topic's text represents a direct free-rehearsal take rather than an interview question angle. */
export function isFreeRehearsalTopic(topicText: string): boolean {
  return topicText.startsWith(FREE_REHEARSAL_PREFIX);
}

const INVALID_COMPETENCIES_MESSAGE = "Choose competencies from the list.";
const INVALID_READINESS_MESSAGE = "Choose a valid readiness status.";

const storyReadinessSchema = z.enum(STORY_READINESS_IDS, { error: INVALID_READINESS_MESSAGE });

export const storyInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give your story a title.")
    .max(STORY_LIMITS.title, `Keep the title under ${STORY_LIMITS.title} characters.`),
  situation: z
    .string()
    .trim()
    .max(STORY_LIMITS.note, `Keep the Situation notes under ${STORY_LIMITS.note} characters.`)
    .default(""),
  task: z
    .string()
    .trim()
    .max(STORY_LIMITS.note, `Keep the Task notes under ${STORY_LIMITS.note} characters.`)
    .default(""),
  action: z
    .string()
    .trim()
    .max(STORY_LIMITS.note, `Keep the Action notes under ${STORY_LIMITS.note} characters.`)
    .default(""),
  result: z
    .string()
    .trim()
    .max(STORY_LIMITS.note, `Keep the Result notes under ${STORY_LIMITS.note} characters.`)
    .default(""),
  competencies: z
    .array(z.enum(COMPETENCY_IDS, { error: INVALID_COMPETENCIES_MESSAGE }), { error: INVALID_COMPETENCIES_MESSAGE })
    .default([])
    .transform((ids): CompetencyId[] => [...new Set(ids)]),
  readiness: storyReadinessSchema.default("draft"),
});

export type StoryInput = z.infer<typeof storyInputSchema>;

function formString(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export function parseStoryFormData(
  formData: FormData,
): { success: true; data: StoryInput } | { success: false; error: string } {
  const rawReadiness = formData.get("readiness");
  const readiness = rawReadiness === null ? undefined : typeof rawReadiness === "string" ? rawReadiness : "";

  const rawCompetencies = formData.getAll("competencies");
  const competencies: unknown[] = rawCompetencies.map((value) => (typeof value === "string" ? value : ""));

  const parsed = storyInputSchema.safeParse({
    title: formString(formData, "title"),
    situation: formString(formData, "situation"),
    task: formString(formData, "task"),
    action: formString(formData, "action"),
    result: formString(formData, "result"),
    competencies,
    readiness,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === "competencies") {
      return { success: false, error: INVALID_COMPETENCIES_MESSAGE };
    }
    if (issue?.path[0] === "readiness") {
      return { success: false, error: INVALID_READINESS_MESSAGE };
    }
    return { success: false, error: issue?.message ?? "Check your story details and try again." };
  }

  return { success: true, data: parsed.data };
}
