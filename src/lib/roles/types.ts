import { z } from "zod";

import { competencyIdSchema } from "@/lib/competencies";
import { formString } from "@/lib/forms";

export const RESUME_MAX_LENGTH = 30_000;
export const TITLE_MAX_LENGTH = 120;
export const COMPANY_MAX_LENGTH = 120;
export const SENIORITY_MAX_LENGTH = 80;
export const JOB_DESCRIPTION_MAX_LENGTH = 30_000;
export const BAR_NOTE_MAX_LENGTH = 300;
export const SUMMARY_MAX_LENGTH = 600;

export const MIN_EXTRACTED_COMPETENCIES = 4;
export const MAX_BRIEF_COMPETENCIES = 6;

export const SENIORITY_SUGGESTIONS = [
  "Junior / Associate",
  "Mid-level",
  "Senior",
  "Staff",
  "Principal",
  "Engineering Manager",
  "Director",
] as const;

const roleBriefCompetencySchema = z.object({
  competencyId: competencyIdSchema,
  barNote: z
    .string()
    .trim()
    .min(1, "Enter a bar note for each selected competency.")
    .max(BAR_NOTE_MAX_LENGTH, `Bar notes must be ${BAR_NOTE_MAX_LENGTH} characters or fewer.`),
});

export type RoleBriefCompetency = z.infer<typeof roleBriefCompetencySchema>;

export const roleBriefSchema = z.object({
  seniorityLevel: z
    .string()
    .trim()
    .min(1, "Enter a seniority level.")
    .max(SENIORITY_MAX_LENGTH, `Seniority level must be ${SENIORITY_MAX_LENGTH} characters or fewer.`),
  competencies: z
    .array(roleBriefCompetencySchema)
    .min(1, "Select at least one competency.")
    .max(MAX_BRIEF_COMPETENCIES, `Select at most ${MAX_BRIEF_COMPETENCIES} competencies.`)
    .refine(
      (items) => new Set(items.map((item) => item.competencyId)).size === items.length,
      "Each competency can only be listed once.",
    ),
  summary: z
    .string()
    .trim()
    .max(SUMMARY_MAX_LENGTH, `Summary must be ${SUMMARY_MAX_LENGTH} characters or fewer.`)
    .transform((value) => (value ? value : undefined))
    .optional(),
});

export type RoleBrief = z.infer<typeof roleBriefSchema>;

export const speakerProfileInputSchema = z.object({
  resumeText: z
    .string()
    .trim()
    .max(
      RESUME_MAX_LENGTH,
      `Resume / background must be ${RESUME_MAX_LENGTH.toLocaleString("en-GB")} characters or fewer.`,
    ),
});

export const targetRoleInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a job title.")
    .max(TITLE_MAX_LENGTH, `Job title must be ${TITLE_MAX_LENGTH} characters or fewer.`),
  company: z
    .string()
    .trim()
    .max(COMPANY_MAX_LENGTH, `Company must be ${COMPANY_MAX_LENGTH} characters or fewer.`)
    .nullish()
    .transform((value) => (value ? value : null)),
  seniorityLevel: z
    .string()
    .trim()
    .min(1, "Enter a seniority level.")
    .max(SENIORITY_MAX_LENGTH, `Seniority level must be ${SENIORITY_MAX_LENGTH} characters or fewer.`),
  jobDescription: z
    .string()
    .trim()
    .min(1, "Paste a job description.")
    .max(
      JOB_DESCRIPTION_MAX_LENGTH,
      `Job description must be ${JOB_DESCRIPTION_MAX_LENGTH.toLocaleString("en-GB")} characters or fewer.`,
    ),
});

export type TargetRoleInput = z.infer<typeof targetRoleInputSchema>;

export function parseTargetRoleFormData(
  formData: FormData,
): { success: true; data: TargetRoleInput } | { success: false; error: string } {
  const parsed = targetRoleInputSchema.safeParse({
    title: formString(formData, "title"),
    company: formString(formData, "company"),
    seniorityLevel: formString(formData, "seniorityLevel"),
    jobDescription: formString(formData, "jobDescription"),
  });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Check the role details and try again." };
  }
  return { success: true, data: parsed.data };
}

export function parseOptionalRoleBrief(
  formData: FormData,
): { ok: true; value: RoleBrief | null | undefined } | { ok: false; error: string } {
  const raw = formData.get("roleBrief");
  if (raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "string") return { ok: false, error: "Invalid Role Brief data." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (trimmed === "null") return { ok: true, value: null };

  let decoded: unknown;
  try {
    decoded = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Invalid Role Brief format." };
  }

  const parsed = roleBriefSchema.safeParse(decoded);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid Role Brief." };
  }
  return { ok: true, value: parsed.data };
}

export function parseRoleBrief(formData: FormData): { ok: true; value: RoleBrief } | { ok: false; error: string } {
  const parsed = parseOptionalRoleBrief(formData);
  if (!parsed.ok) return parsed;
  if (!parsed.value) return { ok: false, error: "Invalid Role Brief." };
  return { ok: true, value: parsed.value };
}
