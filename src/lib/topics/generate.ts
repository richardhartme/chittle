import { and, desc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { topics, type Category, type SpeakerProfile, type TargetRole } from "@/db/schema";
import { askClaudeStructured } from "@/lib/claude";
import { env } from "@/lib/env";
import { askStructured, topicModelForProvider, type LlmCredentials } from "@/lib/llm";
import {
  sanitisePromptText,
  speakerProfileSection,
  targetRoleSection,
  UNTRUSTED_DATA_GUIDANCE,
} from "@/lib/roles/prompt";

const BATCH_SIZE = 10;
const ROLE_BATCH_SIZE = 5;
// How many existing topics to show the model so it avoids repeating them.
const EXISTING_CONTEXT_LIMIT = 200;
const MAX_TOKENS = 1500;
const TOPIC_GENERATION_TIMEOUT_MS = 45_000;
const TOPIC_MIN_LENGTH = 5;
const TOPIC_MAX_LENGTH = 300;

export const generatedTopicsSchema = z.object({
  topics: z.array(z.string()).describe("Generated interview questions."),
});

const SHARED_SYSTEM_PROMPT =
  "You write realistic interview questions in British English for candidates preparing for job interviews. " +
  "Each topic is a single interview question someone could answer in two to five minutes, suited to the " +
  "requested interview category. " +
  UNTRUSTED_DATA_GUIDANCE;

const ROLE_SYSTEM_PROMPT =
  "You write tailored interview questions in British English for a speaker preparing for a specific target role. " +
  "Each question should be a single realistic interview question someone could answer in two to five minutes, " +
  "calibrated to the target role's seniority, priority competencies, and hiring bar (and drawing on the speaker's " +
  "background where provided without quoting private details awkwardly). " +
  UNTRUSTED_DATA_GUIDANCE;

function cleanGeneratedTopics(raw: string[], existing: { text: string }[] = []): string[] {
  const seen = new Set(existing.map((t) => t.text.toLowerCase()));
  const cleaned: string[] = [];
  for (const item of raw) {
    const text = item.trim();
    if (text.length < TOPIC_MIN_LENGTH || text.length > TOPIC_MAX_LENGTH) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(text);
  }
  return cleaned;
}

export function canGenerateTopics(): boolean {
  return Boolean(env.anthropicApiKey);
}

/**
 * Asks Claude for a fresh batch of shared interview questions for a category and stores
 * them. Returns how many new topics were actually inserted.
 */
export async function generateTopics(category: Category): Promise<number> {
  if (!env.anthropicApiKey) return 0;

  const existing = await db
    .select({ text: topics.text })
    .from(topics)
    // Shared topics only: custom and role-tailored topics are private to their authors.
    .where(and(eq(topics.categoryId, category.id), isNull(topics.userId)))
    .orderBy(desc(topics.createdAt))
    .limit(EXISTING_CONTEXT_LIMIT);

  const { topics: raw } = await askClaudeStructured({
    schema: generatedTopicsSchema,
    model: env.topicModel,
    maxTokens: MAX_TOKENS,
    thinking: false,
    system: SHARED_SYSTEM_PROMPT,
    content:
      `Category: ${category.name}\n` +
      `Write ${BATCH_SIZE} new, varied interview questions for this category.\n` +
      (existing.length
        ? `Do not repeat or closely paraphrase any of these existing questions:\n${existing.map((t) => `- ${sanitisePromptText(t.text)}`).join("\n")}`
        : ""),
    apiKey: env.anthropicApiKey,
    timeoutMs: TOPIC_GENERATION_TIMEOUT_MS,
  });

  const generated = cleanGeneratedTopics(raw, existing);
  if (generated.length === 0) return 0;

  const inserted = await db
    .insert(topics)
    .values(generated.map((text) => ({ categoryId: category.id, text, source: "generated" as const })))
    .onConflictDoNothing()
    .returning({ id: topics.id });
  return inserted.length;
}

/**
 * Generates private, role-tailored interview questions for a speaker using their Target Role's Role
 * Brief (or job description if no brief is filled in yet) and optional Resume / Background. Strictly
 * BYOK (ADR 0002): uses the speaker's active AI provider key with zero automatic retries so private
 * resume and JD context is never sent under the server key and failures never multiply charges.
 * Stored as private user-owned topics so details never leak to other speakers.
 */
export async function generateRoleTopics(
  userId: string,
  category: Category,
  role: TargetRole,
  profile: SpeakerProfile | null,
  llm: LlmCredentials,
): Promise<number> {
  if (!llm.key) return 0;

  const existing = await db
    .select({ text: topics.text })
    .from(topics)
    // Only shared topics and this speaker's own private topics; never another user's.
    .where(and(eq(topics.categoryId, category.id), or(isNull(topics.userId), eq(topics.userId, userId))))
    .orderBy(desc(topics.createdAt))
    .limit(EXISTING_CONTEXT_LIMIT);

  const roleContext = `${targetRoleSection(role)}${speakerProfileSection(profile?.resumeText)}`.trim();

  const { topics: raw } = await askStructured({
    provider: llm.provider,
    apiKey: llm.key,
    schema: generatedTopicsSchema,
    model: topicModelForProvider(llm.provider),
    maxTokens: MAX_TOKENS,
    thinking: false,
    system: ROLE_SYSTEM_PROMPT,
    content:
      `Category: ${category.name}\n` +
      `${roleContext}\n\n` +
      `Write ${ROLE_BATCH_SIZE} new, varied interview questions tailored to this role and category.\n` +
      (existing.length
        ? `Do not repeat or closely paraphrase any of these existing questions:\n${existing.map((t) => `- ${sanitisePromptText(t.text)}`).join("\n")}`
        : ""),
    timeoutMs: TOPIC_GENERATION_TIMEOUT_MS,
  });

  const generated = cleanGeneratedTopics(raw, existing);
  if (generated.length === 0) return 0;

  const inserted = await db
    .insert(topics)
    .values(
      generated.map((text) => ({
        categoryId: category.id,
        text,
        source: "generated" as const,
        userId,
        targetRoleId: role.id,
      })),
    )
    .returning({ id: topics.id });
  return inserted.length;
}
