"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db } from "@/db";
import { categories, type FocusVote, focusVote, provider, recordings, topics } from "@/db/schema";
import { startAssessment } from "@/lib/assessment";
import { deleteUserAccount } from "@/lib/auth/account";
import { consumeMagicLink, normaliseEmail, requestMagicLink } from "@/lib/auth/magic-link";
import { clearSessionCookie, createSession, destroySession, requireUser } from "@/lib/auth/session";
import { saveFocusVote, type SaveFocusVoteResult } from "@/lib/focus-votes";
import { customTopicText, practiceAgainHref } from "@/lib/practice";
import * as providerKeyStore from "@/lib/provider-keys";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getStorage } from "@/lib/storage";
import { createCustomTopic } from "@/lib/topics/next-topic";

export type FormState = { error?: string; sent?: boolean } | undefined;

function formField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 15;
const LOGIN_EMAIL_LIMIT = 5;

export async function requestLoginLink(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = z.email().safeParse(normaliseEmail(formField(formData, "email")));
  if (!email.success) return { error: "Enter a valid email address." };

  const ip = getClientIp(await headers());
  const ipLimit = checkRateLimit({ key: `login:ip:${ip}`, limit: LOGIN_IP_LIMIT, windowMs: LOGIN_RATE_WINDOW_MS });
  if (!ipLimit.allowed) {
    return { error: "Too many sign-in requests. Try again in a few minutes." };
  }
  const emailLimit = checkRateLimit({
    key: `login:email:${email.data}`,
    limit: LOGIN_EMAIL_LIMIT,
    windowMs: LOGIN_RATE_WINDOW_MS,
  });
  if (!emailLimit.allowed) {
    return { error: "Too many sign-in requests. Try again in a few minutes." };
  }

  try {
    await requestMagicLink(email.data);
  } catch (err) {
    console.error("Failed to send magic link", err);
    return { error: "Couldn't send your sign-in link. Try again." };
  }
  return { sent: true };
}

export async function verifyLoginLink(formData: FormData) {
  const user = await consumeMagicLink(formField(formData, "token"));
  if (!user) redirect("/login?error=invalid");

  await destroySession();
  await createSession(user.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/");
}

export type ProviderKeyState = { error?: string; saved?: boolean } | undefined;

const providerSchema = z.enum(provider.enumValues);

export async function saveProviderKey(_prev: ProviderKeyState, formData: FormData): Promise<ProviderKeyState> {
  const user = await requireUser();
  const which = providerSchema.safeParse(formData.get("provider"));
  if (!which.success) return { error: "Unknown provider." };
  const key = formField(formData, "key").trim();
  if (!key) return { error: "Paste a key to save." };

  const result = await providerKeyStore.saveProviderKey(user.id, which.data, key);
  if ("error" in result) return result;
  refresh();
  return { saved: true };
}

export async function removeProviderKey(formData: FormData) {
  const user = await requireUser();
  const which = providerSchema.safeParse(formData.get("provider"));
  if (!which.success) return;

  // Scoped to the signed-in user, so nobody can remove another speaker's key.
  await providerKeyStore.removeProviderKey(user.id, which.data);
  refresh();
}

/**
 * Assess (an unassessed recording), Retry (a failed or stalled one) and Re-assess (a done one, from its
 * stored transcript) all start an assessment.
 */
export async function assessRecording(formData: FormData) {
  const user = await requireUser();
  const id = z.uuid().safeParse(formData.get("recordingId"));
  if (!id.success) return;

  // Scoped to the signed-in user, so nobody can spend another speaker's keys.
  const [recording] = await db
    .select({ id: recordings.id, userId: recordings.userId })
    .from(recordings)
    .where(and(eq(recordings.id, id.data), eq(recordings.userId, user.id)));
  if (!recording) return;

  await startAssessment(recording);
  refresh();
}

const focusVoteSchema = z.object({
  recordingId: z.uuid(),
  area: z.string().min(1),
  vote: z.enum(focusVote.enumValues).nullable(),
});

/**
 * Casts, changes or (with `null`) clears a focus vote on one of a recording's areas to improve. Called
 * by the results page's toggles, which update optimistically, so it returns rather than refreshing.
 */
export async function setFocusVote(
  recordingId: string,
  area: string,
  vote: FocusVote | null,
): Promise<SaveFocusVoteResult> {
  const user = await requireUser();
  const input = focusVoteSchema.safeParse({ recordingId, area, vote });
  if (!input.success) return { error: "Couldn't save that vote." };

  // Scoped to the signed-in user, so nobody can vote on another speaker's recording.
  return saveFocusVote(user.id, input.data.recordingId, input.data.area, input.data.vote);
}

export async function deleteRecording(formData: FormData) {
  const user = await requireUser();
  const id = z.uuid().safeParse(formData.get("recordingId"));
  if (!id.success) redirect("/library");

  const [recording] = await db
    .select()
    .from(recordings)
    .where(and(eq(recordings.id, id.data), eq(recordings.userId, user.id)));

  if (recording) {
    // File first: a failure leaves the row (and so the recording) intact and retryable.
    await getStorage().delete(recording.storageKey);
    await db.delete(recordings).where(eq(recordings.id, recording.id));
  }
  redirect("/library");
}

export async function deleteAccount(formData: FormData) {
  const user = await requireUser();
  if (normaliseEmail(formField(formData, "confirm")) !== normaliseEmail(user.email)) {
    redirect("/account?error=confirm");
  }

  await deleteUserAccount(user.id, user.email);
  await clearSessionCookie();
  try {
    await getStorage().deletePrefix(user.id);
  } catch (err) {
    console.error(`Failed to delete stored files for deleted user ${user.id}:`, err);
  }
  redirect("/");
}

/**
 * Saves one of a recording's likely follow-up questions as a private custom topic in the same
 * category and opens practice with the category, Target Role, attached Story (when present), and
 * recording mode pre-filled.
 */
export async function practiseFollowUp(formData: FormData) {
  const user = await requireUser();
  const id = z.uuid().safeParse(formData.get("recordingId"));
  const question = customTopicText.safeParse(formField(formData, "question"));
  if (!id.success || !question.success) return;

  // Scoped to the signed-in user so nobody can inspect or fork another speaker's recording.
  const [row] = await db
    .select({ recording: recordings, categorySlug: categories.slug })
    .from(recordings)
    .innerJoin(topics, eq(topics.id, recordings.topicId))
    .innerJoin(categories, eq(categories.id, topics.categoryId))
    .where(and(eq(recordings.id, id.data), eq(recordings.userId, user.id)));
  if (!row) return;

  const customTopic = await createCustomTopic(user.id, row.categorySlug, question.data);
  if (!customTopic) return;

  redirect(
    practiceAgainHref({
      topicId: customTopic.id,
      durationSeconds: row.recording.durationSeconds,
      mimeType: row.recording.mimeType,
      storyId: row.recording.storyId,
      targetRoleId: row.recording.targetRoleId,
    }),
  );
}
