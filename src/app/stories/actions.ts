"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { createStory, deleteStory, parseStoryFormData, updateStory } from "@/lib/stories";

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
