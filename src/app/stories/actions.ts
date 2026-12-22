"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth/session";
import { isUuid, type SaveActionState } from "@/lib/forms";
import { DEFAULT_SPEAK_SECONDS, setupHref } from "@/lib/practice";
import {
  createStory,
  deleteStory,
  findOrCreateRehearsalTopic,
  getStory,
  parseStoryFormData,
  prepareStoryDraft,
  promoteRecordingToStory,
  updateStory,
  type StoryInput,
} from "@/lib/stories";

type StoryDraftActionResult = { draft: StoryInput } | { error: string };

export async function createStoryAction(_prev: SaveActionState, formData: FormData): Promise<SaveActionState> {
  const user = await requireUser();
  const parsed = parseStoryFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const story = await createStory(user.id, parsed.data);
  redirect(`/stories/${story.id}`);
}

export async function updateStoryAction(_prev: SaveActionState, formData: FormData): Promise<SaveActionState> {
  const user = await requireUser();
  const storyId = formData.get("storyId");
  if (!isUuid(storyId)) return { error: "Story not found." };

  const parsed = parseStoryFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const updated = await updateStory(user.id, storyId, parsed.data);
  if (!updated) return { error: "Story not found." };

  refresh();
  return { saved: true };
}

export async function deleteStoryAction(formData: FormData) {
  const user = await requireUser();
  const storyId = formData.get("storyId");
  if (isUuid(storyId)) {
    // Scoped to the signed-in user, so nobody can delete another speaker's story.
    await deleteStory(user.id, storyId);
  }
  redirect("/stories");
}

/** Starts a direct free-rehearsal recording session for one of the speaker's Stories. */
export async function rehearseStoryAction(formData: FormData) {
  const user = await requireUser();
  const storyId = formData.get("storyId");
  if (!isUuid(storyId)) redirect("/stories");

  const story = await getStory(user.id, storyId);
  if (!story) redirect("/stories");

  const topic = await findOrCreateRehearsalTopic(user.id, story);
  if (!topic) redirect(`/practice?story=${story.id}`);

  const mode = formData.get("mode") === "audio" ? "audio" : "video";

  redirect(
    setupHref("/practice/record", {
      topicId: topic.id,
      speakSeconds: DEFAULT_SPEAK_SECONDS,
      mode,
      storyId: story.id,
    }),
  );
}

/**
 * Prepares a pre-filled Story draft from an owned, unlinked recording's assessment ideal version
 * (or transcript fallback) for the speaker to review and edit before saving.
 */
export async function prepareStoryDraftAction(recordingId: string): Promise<StoryDraftActionResult> {
  const user = await requireUser();
  if (!isUuid(recordingId)) return { error: "Recording not found." };

  const outcome = await prepareStoryDraft(user.id, recordingId);
  if (!outcome.ok) {
    return {
      error:
        outcome.reason === "already_linked" ? "This recording is already linked to a story." : "Recording not found.",
    };
  }
  return { draft: outcome.draft };
}

/**
 * Creates a new Story from the speaker's reviewed draft, links the owned unlinked recording to it,
 * and redirects to the new Story's detail page.
 */
export async function promoteRecordingToStoryAction(
  _prev: SaveActionState,
  formData: FormData,
): Promise<SaveActionState> {
  const user = await requireUser();
  const recordingId = formData.get("recordingId");
  if (!isUuid(recordingId)) return { error: "Recording not found." };

  const parsed = parseStoryFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const outcome = await promoteRecordingToStory(user.id, recordingId, parsed.data);
  if (!outcome.ok) {
    return {
      error:
        outcome.reason === "already_linked" ? "This recording is already linked to a story." : "Recording not found.",
    };
  }

  redirect(`/stories/${outcome.story.id}`);
}
