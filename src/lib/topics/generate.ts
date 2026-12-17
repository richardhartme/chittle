import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, isNull, or } from "drizzle-orm";

import { db } from "@/db";
import { topics, type Category, type SpeakerProfile, type TargetRole } from "@/db/schema";
import { COMPETENCY_BY_ID } from "@/lib/competencies";
import { env } from "@/lib/env";
import { redactForLogs } from "@/lib/logging";

import { parseTopicList } from "./parse";

const BATCH_SIZE = 10;
const ROLE_BATCH_SIZE = 5;
// How many existing topics to show the model so it avoids repeating them.
const EXISTING_CONTEXT_LIMIT = 200;
const JD_FALLBACK_MAX_CHARS = 2500;
const RESUME_MAX_CHARS = 4000;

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

  const client = new Anthropic({ apiKey: env.anthropicApiKey });
  const message = await client.messages.create({
    model: env.topicModel,
    max_tokens: 1500,
    system:
      "You write realistic interview questions in British English for candidates preparing for job interviews. " +
      "Each prompt is a single interview question someone could answer in two to five minutes, suited to the " +
      "requested interview category. Reply with only a JSON array of strings.",
    messages: [
      {
        role: "user",
        content:
          `Category: ${category.name}\n` +
          `Write ${BATCH_SIZE} new, varied interview questions for this category.\n` +
          (existing.length
            ? `Do not repeat or closely paraphrase any of these existing questions:\n${existing.map((t) => `- ${t.text}`).join("\n")}`
            : ""),
      },
    ],
  });

  const raw = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  const generated = parseTopicList(raw);

  const inserted = await db
    .insert(topics)
    .values(generated.map((text) => ({ categoryId: category.id, text, source: "generated" as const })))
    .onConflictDoNothing()
    .returning({ id: topics.id });
  return inserted.length;
}

function buildRoleContext(role: TargetRole, profile: SpeakerProfile | null): string {
  const lines = [
    `Target role: ${role.title}${role.company ? ` at ${role.company}` : ""}`,
    `Seniority level: ${role.roleBrief?.seniorityLevel ?? role.seniorityLevel}`,
  ];

  if (role.roleBrief) {
    if (role.roleBrief.summary) lines.push(`Role summary: ${role.roleBrief.summary}`);
    if (role.roleBrief.competencies.length > 0) {
      lines.push("Priority competencies and hiring bar:");
      for (const item of role.roleBrief.competencies) {
        const label = COMPETENCY_BY_ID[item.competencyId].label;
        lines.push(`- ${label}: ${item.barNote}`);
      }
    }
  } else if (role.jobDescription.trim()) {
    const excerpt = role.jobDescription.trim().slice(0, JD_FALLBACK_MAX_CHARS);
    lines.push("", "<job_description>", excerpt, "</job_description>");
  }

  const resume = profile?.resumeText.trim();
  if (resume) {
    lines.push("", "<speaker_background>", resume.slice(0, RESUME_MAX_CHARS), "</speaker_background>");
  }

  return lines.join("\n");
}

/**
 * Generates private, role-tailored interview questions for a speaker using their Target Role's Role
 * Brief (or job description if no brief is filled in yet) and optional Resume / Background. Strictly
 * BYOK (ADR 0002): uses the speaker's own Anthropic API key so private resume and JD context is
 * never sent under the server key. Stored as private user-owned topics so details never leak to
 * other speakers.
 */
export async function generateRoleTopics(
  userId: string,
  category: Category,
  role: TargetRole,
  profile: SpeakerProfile | null,
  apiKey: string,
): Promise<number> {
  if (!apiKey) return 0;

  const existing = await db
    .select({ text: topics.text })
    .from(topics)
    // Only shared topics and this speaker's own private topics; never another user's.
    .where(and(eq(topics.categoryId, category.id), or(isNull(topics.userId), eq(topics.userId, userId))))
    .orderBy(desc(topics.createdAt))
    .limit(EXISTING_CONTEXT_LIMIT);

  const client = new Anthropic({ apiKey });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: env.topicModel,
      max_tokens: 1500,
      system:
        "You write tailored interview questions in British English for a speaker preparing for a specific target role. " +
        "Each question should be a single realistic interview question someone could answer in two to five minutes, " +
        "calibrated to the target role's seniority, priority competencies, and hiring bar (and drawing on the speaker's " +
        "background where provided without quoting private details awkwardly). Reply with only a JSON array of strings.",
      messages: [
        {
          role: "user",
          content:
            `Category: ${category.name}\n` +
            `${buildRoleContext(role, profile)}\n\n` +
            `Write ${ROLE_BATCH_SIZE} new, varied interview questions tailored to this role and category.\n` +
            (existing.length
              ? `Do not repeat or closely paraphrase any of these existing questions:\n${existing.map((t) => `- ${t.text}`).join("\n")}`
              : ""),
        },
      ],
    });
  } catch (err) {
    throw new Error(redactForLogs(err, [apiKey]));
  }

  const raw = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  const existingTexts = new Set(existing.map((t) => t.text.toLowerCase()));
  const generated = parseTopicList(raw).filter((text) => {
    const key = text.toLowerCase();
    if (existingTexts.has(key)) return false;
    existingTexts.add(key);
    return true;
  });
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
