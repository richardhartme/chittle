import { z } from "zod";

import type { LlmProvider } from "@/db/schema";
import { buildStructuredRequest } from "@/lib/claude";
import { COMPETENCIES, competencyIdSchema } from "@/lib/competencies";
import { askStructured, DEFAULT_LLM_MODELS, type LlmCredentials } from "@/lib/llm";

import { sanitisePromptText, UNTRUSTED_DATA_GUIDANCE } from "./prompt";
import {
  BAR_NOTE_MAX_LENGTH,
  MAX_BRIEF_COMPETENCIES,
  MIN_EXTRACTED_COMPETENCIES,
  type RoleBrief,
  type RoleBriefCompetency,
  roleBriefSchema,
  SENIORITY_MAX_LENGTH,
  SUMMARY_MAX_LENGTH,
} from "./types";

/** Plenty of room for adaptive thinking / reasoning plus a compact structured Role Brief. */
const MAX_TOKENS = 16_000;
const TIMEOUT_MS = 2 * 60 * 1000;

export const roleBriefExtractionSchema = z.object({
  seniorityLevel: z
    .string()
    .describe(
      "The target seniority level for this role, refined from the job title and description (e.g. Senior, Staff, Engineering Manager).",
    ),
  summary: z
    .string()
    .describe("A concise 1–2 sentence summary of what the hiring panel is fundamentally selecting for in this role."),
  competencies: z
    .array(
      z.object({
        competencyId: competencyIdSchema.describe("Exact ID from the shared core competency taxonomy."),
        barNote: z
          .string()
          .describe(
            "One crisp sentence describing what 'meets the bar' looks like for this competency at this role's seniority.",
          ),
      }),
    )
    .describe(
      `Ordered array of ${MIN_EXTRACTED_COMPETENCIES}–${MAX_BRIEF_COMPETENCIES} highest-priority unique competencies for this role.`,
    ),
});

const taxonomyList = COMPETENCIES.map((c) => `- \`${c.id}\` (${c.label}): ${c.description}`).join("\n");

const SYSTEM_PROMPT = `You are an experienced hiring bar raiser turning a job description into an actionable interview Role Brief.

Shared core competency taxonomy (you MUST only use these exact \`competencyId\` values):
${taxonomyList}

Instructions:
- Identify the role's seniority level (respecting the speaker's stated level unless the job description clearly specifies a more precise level).
- Pick the ${MIN_EXTRACTED_COMPETENCIES} to ${MAX_BRIEF_COMPETENCIES} most important competencies from the taxonomy above, ordered from highest priority to lowest. Never repeat a competency ID.
- For each selected competency, write one crisp, concrete line (\`barNote\`) describing what "meets the bar" looks like for this specific role and seniority level — avoid generic platitudes.
- Write a concise 1–2 sentence \`summary\` capturing what this role is fundamentally hiring for.
- Write in British English.
- ${UNTRUSTED_DATA_GUIDANCE}`;

export type ExtractRoleBriefInput = {
  title: string;
  company: string | null;
  seniorityLevel: string;
  jobDescription: string;
};

function userMessage(input: ExtractRoleBriefInput): string {
  const lines = [`Job title: ${sanitisePromptText(input.title)}`];
  if (input.company) lines.push(`Company: ${sanitisePromptText(input.company)}`);
  lines.push(`Stated seniority level: ${sanitisePromptText(input.seniorityLevel)}`);
  lines.push(
    "",
    "<job_description>",
    sanitisePromptText(input.jobDescription),
    "</job_description>",
    "",
    "Extract the Role Brief.",
  );
  return lines.join("\n");
}

function roleBriefOptions(input: ExtractRoleBriefInput, provider: LlmProvider = "anthropic") {
  return {
    schema: roleBriefExtractionSchema,
    model: DEFAULT_LLM_MODELS[provider],
    maxTokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    content: userMessage(input),
  };
}

/** The Anthropic request for extracting a Target Role's structured Role Brief. */
export function buildRoleBriefRequest(input: ExtractRoleBriefInput) {
  return buildStructuredRequest(roleBriefOptions(input, "anthropic"));
}

/**
 * Extracts a structured Role Brief using the speaker's active AI provider key (per ADR 0002).
 * Throws on any API or validation error so callers can handle failure gracefully without losing user data.
 */
export async function extractRoleBrief(input: ExtractRoleBriefInput, llm: LlmCredentials): Promise<RoleBrief> {
  const raw = await askStructured({
    ...roleBriefOptions(input, llm.provider),
    provider: llm.provider,
    apiKey: llm.key,
    timeoutMs: TIMEOUT_MS,
  });

  const seen = new Set<string>();
  const competencies: RoleBriefCompetency[] = [];
  for (const item of raw.competencies) {
    if (seen.has(item.competencyId)) continue;
    const barNote = item.barNote.trim().slice(0, BAR_NOTE_MAX_LENGTH);
    if (!barNote) continue;
    seen.add(item.competencyId);
    competencies.push({ competencyId: item.competencyId, barNote });
    if (competencies.length >= MAX_BRIEF_COMPETENCIES) break;
  }

  const seniorityLevel = (raw.seniorityLevel.trim() || input.seniorityLevel.trim()).slice(0, SENIORITY_MAX_LENGTH);
  const summary = raw.summary.trim().slice(0, SUMMARY_MAX_LENGTH) || undefined;

  return roleBriefSchema.parse({ seniorityLevel, competencies, summary });
}
