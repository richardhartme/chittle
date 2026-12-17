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
  updateStory,
} from "@/lib/stories";

export type StoryFormState = { error?: string; saved?: boolean } | undefined;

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

  redirect(
    setupHref("/practice/record", {
      topicId: topic.id,
      speakSeconds: DEFAULT_SPEAK_SECONDS,
      mode: "video",
      storyId: story.id,
    }),
  );
}
