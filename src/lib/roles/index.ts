import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { type SpeakerProfile, speakerProfiles, type TargetRole, targetRoles } from "@/db/schema";
import { redactForLogs } from "@/lib/logging";
import { getProviderKeys } from "@/lib/provider-keys";

import { extractRoleBrief, type ExtractRoleBriefInput } from "./extract";
import type { RoleBrief, TargetRoleInput } from "./types";

export type SaveTargetRoleResult = {
  role: TargetRole;
  extracted: boolean;
  extractionError?: string;
};

const NO_ANTHROPIC_KEY_MESSAGE =
  "Add an Anthropic key on the Account page to extract a Role Brief, or fill it in manually.";

const EXTRACTION_FAILED_MESSAGE =
  "Saved the role, but couldn't extract the Role Brief. Check your Anthropic key or fill it in manually.";

const REEXTRACTION_FAILED_MESSAGE =
  "Couldn't extract the Role Brief. Check your Anthropic key or edit the brief manually.";

async function tryExtractWithUserKey(
  userId: string,
  input: ExtractRoleBriefInput,
  failureMessage: string,
): Promise<{ brief?: RoleBrief; extracted: boolean; extractionError?: string; hasKey: boolean }> {
  // Strictly BYOK (ADR 0002): never fall back to a server key.
  const keys = await getProviderKeys(userId);
  const anthropicKey = keys.anthropic;
  if (!anthropicKey) return { extracted: false, hasKey: false };

  try {
    const brief = await extractRoleBrief(input, anthropicKey);
    return { brief, extracted: true, hasKey: true };
  } catch (err) {
    console.error("Role Brief extraction failed:", redactForLogs(err, [anthropicKey]));
    return { extracted: false, extractionError: failureMessage, hasKey: true };
  }
}

/** Returns the speaker's reusable Resume / Background, or null if they haven't saved one yet. */
export async function getSpeakerProfile(userId: string): Promise<SpeakerProfile | null> {
  const [profile] = await db.select().from(speakerProfiles).where(eq(speakerProfiles.userId, userId));
  return profile ?? null;
}

/** Saves or updates the speaker's single reusable Resume / Background. */
export async function saveSpeakerProfile(userId: string, resumeText: string): Promise<SpeakerProfile> {
  const updatedAt = new Date();
  const [profile] = await db
    .insert(speakerProfiles)
    .values({ userId, resumeText, updatedAt })
    .onConflictDoUpdate({
      target: speakerProfiles.userId,
      set: { resumeText, updatedAt },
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
  if (!z.uuid().safeParse(roleId).success) return null;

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
  let roleBrief: RoleBrief | null = options.roleBrief ?? null;
  let extracted = false;
  let extractionError: string | undefined;

  if (options.roleBrief === undefined && options.extract !== false) {
    const attempt = await tryExtractWithUserKey(userId, input, EXTRACTION_FAILED_MESSAGE);
    if (attempt.brief) roleBrief = attempt.brief;
    extracted = attempt.extracted;
    extractionError = attempt.extractionError;
  }

  const now = new Date();
  const [role] = await db
    .insert(targetRoles)
    .values({
      userId,
      title: input.title,
      company: input.company,
      seniorityLevel: input.seniorityLevel,
      jobDescription: input.jobDescription,
      roleBrief,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return { role, extracted, ...(extractionError ? { extractionError } : {}) };
}

/**
 * Updates a speaker-owned Target Role. Returns null if the role doesn't exist or belongs to another
 * speaker. When `reextract` is true, runs Role Brief extraction using the speaker's Anthropic key and
 * preserves the previous Role Brief if extraction fails or no key is saved.
 */
export async function updateTargetRole(
  userId: string,
  roleId: string,
  input: TargetRoleInput,
  options: { roleBrief?: RoleBrief | null; reextract?: boolean } = {},
): Promise<SaveTargetRoleResult | null> {
  if (!z.uuid().safeParse(roleId).success) return null;

  const existing = await getTargetRole(userId, roleId);
  if (!existing) return null;

  let roleBrief: RoleBrief | null = options.roleBrief !== undefined ? options.roleBrief : existing.roleBrief;
  let extracted = false;
  let extractionError: string | undefined;

  if (options.reextract) {
    const attempt = await tryExtractWithUserKey(userId, input, EXTRACTION_FAILED_MESSAGE);
    if (attempt.brief) {
      roleBrief = attempt.brief;
      extracted = true;
    } else if (!attempt.hasKey) {
      extractionError = NO_ANTHROPIC_KEY_MESSAGE;
    } else {
      extractionError = attempt.extractionError;
    }
  }

  const [role] = await db
    .update(targetRoles)
    .set({
      title: input.title,
      company: input.company,
      seniorityLevel: input.seniorityLevel,
      jobDescription: input.jobDescription,
      roleBrief,
      updatedAt: new Date(),
    })
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId)))
    .returning();

  if (!role) return null;
  return { role, extracted, ...(extractionError ? { extractionError } : {}) };
}

/**
 * Re-extracts the Role Brief for an existing speaker-owned Target Role using their Anthropic key.
 * Returns null if the role doesn't exist or belongs to another speaker.
 */
export async function reextractTargetRoleBrief(userId: string, roleId: string): Promise<SaveTargetRoleResult | null> {
  if (!z.uuid().safeParse(roleId).success) return null;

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
    REEXTRACTION_FAILED_MESSAGE,
  );

  if (!attempt.hasKey) {
    return { role: existing, extracted: false, extractionError: NO_ANTHROPIC_KEY_MESSAGE };
  }
  if (!attempt.brief) {
    return {
      role: existing,
      extracted: false,
      extractionError: attempt.extractionError ?? REEXTRACTION_FAILED_MESSAGE,
    };
  }

  const [role] = await db
    .update(targetRoles)
    .set({ roleBrief: attempt.brief, updatedAt: new Date() })
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId)))
    .returning();

  if (!role) return null;
  return { role, extracted: true };
}

/** Deletes a speaker-owned Target Role. Returns true if a row was deleted. */
export async function deleteTargetRole(userId: string, roleId: string): Promise<boolean> {
  if (!z.uuid().safeParse(roleId).success) return false;

  const deleted = await db
    .delete(targetRoles)
    .where(and(eq(targetRoles.id, roleId), eq(targetRoles.userId, userId)))
    .returning({ id: targetRoles.id });
  return deleted.length > 0;
}
