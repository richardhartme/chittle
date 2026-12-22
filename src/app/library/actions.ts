"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { type FocusVote, focusVote } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { saveFocusVote, type SaveFocusVoteResult } from "@/lib/focus-votes";
import { formString, isUuid } from "@/lib/forms";
import { createFollowUpTopicFromRecording, deleteOwnedRecording, triggerRecordingAssessment } from "@/lib/recordings";

/**
 * Assess (an unassessed recording), Retry (a failed or stalled one) and Re-assess (a done one, from its
 * stored transcript) all start an assessment.
 */
export async function assessRecording(formData: FormData) {
  const user = await requireUser();
  const recordingId = formData.get("recordingId");
  if (!isUuid(recordingId)) return;

  // Scoped to the signed-in user, so nobody can spend another speaker's keys.
  const result = await triggerRecordingAssessment(user.id, recordingId);
  if (!result) return;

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
  const recordingId = formData.get("recordingId");
  if (isUuid(recordingId)) {
    await deleteOwnedRecording(user.id, recordingId);
  }
  redirect("/library");
}

/**
 * Saves one of a recording's likely follow-up questions as a private custom topic in the same
 * category and opens practice with the category, Target Role, attached Story (when present), and
 * recording mode pre-filled.
 */
export async function practiseFollowUp(formData: FormData) {
  const user = await requireUser();
  const recordingId = formData.get("recordingId");
  if (!isUuid(recordingId)) return;

  // Scoped to the signed-in user so nobody can inspect or fork another speaker's recording.
  const created = await createFollowUpTopicFromRecording(user.id, recordingId, formString(formData, "question"));
  if (!created) return;

  redirect(created.practiceHref);
}
