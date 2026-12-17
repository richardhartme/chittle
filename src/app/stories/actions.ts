"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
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

export type StoryFormState = { error?: string; saved?: boolean } | undefined;
export type StoryDraftActionResult = { draft: StoryInput } | { error: string };

export async function createStoryAction(_prev: StoryFormState, formData: FormData): Promise<StoryFormState> {
  const user = await requireUser();
  const parsed = parseStoryFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const story = await createStory(user.id, parsed.data);
  redirect(`/stories/${story.id}`);
}

export async function updateStoryAction(_prev: StoryFormState, formData: FormData): Promise<StoryFormState> {
  const user = await requireUser();
  const storyId = z.uuid().safeParse(formData.get("storyId"));
  if (!storyId.success) return { error: "Story not found." };

  const parsed = parseStoryFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const updated = await updateStory(user.id, storyId.data, parsed.data);
  if (!updated) return { error: "Story not found." };

  refresh();
  return { saved: true };
}

export async function deleteStoryAction(formData: FormData) {
  const user = await requireUser();
  const storyId = z.uuid().safeParse(formData.get("storyId"));
  if (storyId.success) {
    // Scoped to the signed-in user, so nobody can delete another speaker's story.
    await deleteStory(user.id, storyId.data);
  }
  redirect("/stories");
}

/** Starts a direct free-rehearsal recording session for one of the speaker's Stories. */
export async function rehearseStoryAction(formData: FormData) {
  const user = await requireUser();
  const storyId = z.uuid().safeParse(formData.get("storyId"));
  if (!storyId.success) redirect("/stories");

  const story = await getStory(user.id, storyId.data);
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
  const id = z.uuid().safeParse(recordingId);
  if (!id.success) return { error: "Recording not found." };

  const outcome = await prepareStoryDraft(user.id, id.data);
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
  _prev: StoryFormState,
  formData: FormData,
): Promise<StoryFormState> {
  const user = await requireUser();
  const recordingId = z.uuid().safeParse(formData.get("recordingId"));
  if (!recordingId.success) return { error: "Recording not found." };

  const parsed = parseStoryFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const outcome = await promoteRecordingToStory(user.id, recordingId.data, parsed.data);
  if (!outcome.ok) {
    return {
      error:
        outcome.reason === "already_linked" ? "This recording is already linked to a story." : "Recording not found.",
    };
  }

  redirect(`/stories/${outcome.story.id}`);
}
