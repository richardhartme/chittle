import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { type SpeakerProfile, speakerProfiles, type TargetRole, targetRoles } from "@/db/schema";
import { isUuid } from "@/lib/forms";
import { redactForLogs } from "@/lib/logging";
import { getActiveLlmProviderKey, providerDetails } from "@/lib/provider-keys";

import { extractRoleBrief, type ExtractRoleBriefInput } from "./extract";
import {
  type RoleBrief,
  roleBriefSchema,
  speakerProfileInputSchema,
  type TargetRoleInput,
  targetRoleInputSchema,
} from "./types";

type SaveTargetRoleResult = {
  role: TargetRole;
  extracted: boolean;
  extractionError?: string;
  conflict?: boolean;
};

const NO_LLM_KEY_MESSAGE =
  "Add an Anthropic or OpenAI key on the Account page to extract a Role Brief, or fill it in manually.";

const extractionFailedMessage = (providerLabel?: string) =>
  `Saved the role, but couldn't extract the Role Brief. Check your ${providerLabel ?? "AI provider"} key or fill it in manually.`;

const reextractionFailedMessage = (providerLabel?: string) =>
  `Couldn't extract the Role Brief. Check your ${providerLabel ?? "AI provider"} key or edit the brief manually.`;

const CONCURRENT_EDIT_MESSAGE =
  "This Target Role was updated while extracting the Role Brief. Your recent edits were kept — re-extract again if you still want to replace the brief.";

// Truncated to milliseconds so optimistic-lock timestamps survive the round trip through a JS Date.
const nowMs = () => sql`date_trunc('milliseconds', now())`;
const nextUpdatedAtMs = () =>
  sql`greatest(date_trunc('milliseconds', now()), date_trunc('milliseconds', ${targetRoles.updatedAt}) + interval '1 millisecond')`;
const matchesUpdatedAtMs = (expected: Date) =>
  sql`date_trunc('milliseconds', ${targetRoles.updatedAt}) = ${expected.toISOString()}::timestamptz`;

async function tryExtractWithUserKey(
  userId: string,
  input: ExtractRoleBriefInput,
  failureMessage: (providerLabel?: string) => string,
): Promise<{ brief?: RoleBrief; extracted: boolean; extractionError?: string; hasKey: boolean }> {
  // Strictly BYOK (ADR 0002): never fall back to a server key or to an inactive provider key, and
  // decrypt only the speaker's active AI provider key.
  let keyLookup;
  try {
    keyLookup = await getActiveLlmProviderKey(userId);
  } catch (err) {
    console.error("Failed to read active AI provider key for Role Brief extraction:", redactForLogs(err, []));
    return { extracted: false, extractionError: failureMessage(), hasKey: true };
  }

  if (keyLookup.status === "missing") return { extracted: false, hasKey: false };
  const providerLabel = providerDetails[keyLookup.provider].label;
  if (keyLookup.status === "unreadable") {
    return { extracted: false, extractionError: failureMessage(providerLabel), hasKey: true };
  }

  try {
    const brief = await extractRoleBrief(input, { provider: keyLookup.provider, key: keyLookup.key });
    return { brief, extracted: true, hasKey: true };
  } catch (err) {
    console.error("Role Brief extraction failed:", redactForLogs(err, [keyLookup.key]));
    return { extracted: false, extractionError: failureMessage(providerLabel), hasKey: true };
  }
}

/** Returns the speaker's reusable Resume / Background, or null if they haven't saved one yet. */
export async function getSpeakerProfile(userId: string): Promise<SpeakerProfile | null> {
  const [profile] = await db.select().from(speakerProfiles).where(eq(speakerProfiles.userId, userId));
  return profile ?? null;
}

/** Saves or updates the speaker's single reusable Resume / Background. */
export async function saveSpeakerProfile(userId: string, resumeText: string): Promise<SpeakerProfile> {
  const parsed = speakerProfileInputSchema.parse({ resumeText });
  const [profile] = await db
    .insert(speakerProfiles)
    .values({ userId, resumeText: parsed.resumeText, updatedAt: sql`now()` })
    .onConflictDoUpdate({
      target: speakerProfiles.userId,
      set: { resumeText: parsed.resumeText, updatedAt: sql`now()` },
    })
    .returning();
  return profile;
}

/** Lists all Target Roles owned by the speaker, most recently updated first. */
export async function listTargetRoles(userId: string): Promise<TargetRole[]> {
  return db
    .select()
    .from(targetRoles)
    .where(eq(targetRoles.userId, userId))
    .orderBy(desc(targetRoles.updatedAt), desc(targetRoles.createdAt));
}

/** Loads a single Target Role owned by the speaker, or null if missing, invalid ID, or owned by someone else. */
export async function getTargetRole(userId: string, roleId: string): Promise<TargetRole | null> {
  if (!isUuid(roleId)) return null;

  const [role] = await db
    .select()
    .from(targetRoles)
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId)));
  return role ?? null;
}

/**
 * Creates a Target Role. When no manual Role Brief is supplied and the speaker has saved an Anthropic
 * provider key, extracts a structured Role Brief automatically; without a key it succeeds cleanly with
 * a null Role Brief so the speaker can fill it in manually.
 */
export async function createTargetRole(
  userId: string,
  input: TargetRoleInput,
  options: { roleBrief?: RoleBrief | null; extract?: boolean } = {},
): Promise<SaveTargetRoleResult> {
  const parsedInput = targetRoleInputSchema.parse(input);
  let roleBrief: RoleBrief | null =
    options.roleBrief !== undefined && options.roleBrief !== null ? roleBriefSchema.parse(options.roleBrief) : null;
  let extracted = false;
  let extractionError: string | undefined;

  if (options.roleBrief === undefined && options.extract !== false) {
    const attempt = await tryExtractWithUserKey(userId, parsedInput, extractionFailedMessage);
    if (attempt.brief) roleBrief = attempt.brief;
    extracted = attempt.extracted;
    extractionError = attempt.extractionError;
  }

  const now = nowMs();
  const [role] = await db
    .insert(targetRoles)
    .values({
      userId,
      title: parsedInput.title,
      company: parsedInput.company,
      seniorityLevel: parsedInput.seniorityLevel,
      jobDescription: parsedInput.jobDescription,
      roleBrief,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return { role, extracted, ...(extractionError ? { extractionError } : {}) };
}

/**
 * Updates a speaker-owned Target Role. Returns null if the role doesn't exist or belongs to another
 * speaker. When `reextract` is true, runs Role Brief extraction using the speaker's Anthropic key,
 * preserves the previous Role Brief if extraction fails or no key is saved, and guards the final
 * write with an optimistic lock so concurrent manual Role Brief edits are never overwritten.
 */
export async function updateTargetRole(
  userId: string,
  roleId: string,
  input: TargetRoleInput,
  options: { roleBrief?: RoleBrief | null; reextract?: boolean } = {},
): Promise<SaveTargetRoleResult | null> {
  const parsedInput = targetRoleInputSchema.parse(input);
  const validatedBrief =
    options.roleBrief !== undefined && options.roleBrief !== null
      ? roleBriefSchema.parse(options.roleBrief)
      : options.roleBrief;

  const existing = await getTargetRole(userId, roleId);
  if (!existing) return null;

  let roleBrief: RoleBrief | null = validatedBrief !== undefined ? validatedBrief : existing.roleBrief;
  let extracted = false;
  let extractionError: string | undefined;

  if (options.reextract) {
    const attempt = await tryExtractWithUserKey(userId, parsedInput, extractionFailedMessage);
    if (attempt.brief) {
      roleBrief = attempt.brief;
      extracted = true;
    } else if (!attempt.hasKey) {
      extractionError = NO_LLM_KEY_MESSAGE;
    } else {
      extractionError = attempt.extractionError;
    }
  }

  const whereClause = options.reextract
    ? and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId), matchesUpdatedAtMs(existing.updatedAt))
    : and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId));

  const [role] = await db
    .update(targetRoles)
    .set({
      title: parsedInput.title,
      company: parsedInput.company,
      seniorityLevel: parsedInput.seniorityLevel,
      jobDescription: parsedInput.jobDescription,
      roleBrief,
      updatedAt: nextUpdatedAtMs(),
    })
    .where(whereClause)
    .returning();

  if (!role) {
    if (!options.reextract) return null;
    return resolveOptimisticLockConflict(userId, roleId);
  }
  return { role, extracted, ...(extractionError ? { extractionError } : {}) };
}

async function resolveOptimisticLockConflict(userId: string, roleId: string): Promise<SaveTargetRoleResult | null> {
  const latest = await getTargetRole(userId, roleId);
  if (!latest) return null;
  return { role: latest, extracted: false, conflict: true, extractionError: CONCURRENT_EDIT_MESSAGE };
}

/** Updates only the Role Brief on a speaker-owned Target Role without requiring job description fields. */
export async function updateRoleBrief(
  userId: string,
  roleId: string,
  roleBrief: RoleBrief,
): Promise<TargetRole | null> {
  if (!isUuid(roleId)) return null;

  const validatedBrief = roleBriefSchema.parse(roleBrief);
  const [role] = await db
    .update(targetRoles)
    .set({ roleBrief: validatedBrief, updatedAt: nextUpdatedAtMs() })
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId)))
    .returning();
  return role ?? null;
}

/**
 * Re-extracts the Role Brief for an existing speaker-owned Target Role using their Anthropic key.
 * Returns null if the role doesn't exist or belongs to another speaker. Uses an optimistic lock on
 * `updatedAt` so a slow extraction never overwrites concurrent manual Role Brief edits.
 */
export async function reextractTargetRoleBrief(userId: string, roleId: string): Promise<SaveTargetRoleResult | null> {
  const existing = await getTargetRole(userId, roleId);
  if (!existing) return null;

  const attempt = await tryExtractWithUserKey(
    userId,
    {
      title: existing.title,
      company: existing.company,
      seniorityLevel: existing.seniorityLevel,
      jobDescription: existing.jobDescription,
    },
    reextractionFailedMessage,
  );

  if (!attempt.hasKey) {
    return { role: existing, extracted: false, extractionError: NO_LLM_KEY_MESSAGE };
  }
  if (!attempt.brief) {
    return {
      role: existing,
      extracted: false,
      extractionError: attempt.extractionError ?? reextractionFailedMessage(),
    };
  }

  const [role] = await db
    .update(targetRoles)
    .set({ roleBrief: attempt.brief, updatedAt: nextUpdatedAtMs() })
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId), matchesUpdatedAtMs(existing.updatedAt)))
    .returning();

  if (!role) return resolveOptimisticLockConflict(userId, roleId);
  return { role, extracted: true };
}

/** Deletes a speaker-owned Target Role. Returns true if a row was deleted. */
export async function deleteTargetRole(userId: string, roleId: string): Promise<boolean> {
  if (!isUuid(roleId)) return false;

  const deleted = await db
    .delete(targetRoles)
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId)))
    .returning({ id: targetRoles.id });
  return deleted.length > 0;
}
