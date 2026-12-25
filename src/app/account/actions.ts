"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { llmProvider, provider } from "@/db/schema";
import { deleteUserAccount } from "@/lib/auth/account";
import { normaliseEmail } from "@/lib/auth/magic-link";
import { clearSessionCookie, requireUser } from "@/lib/auth/session";
import { formString, type SaveActionState } from "@/lib/forms";
import * as providerKeyStore from "@/lib/provider-keys";
import { getStorage } from "@/lib/storage";

const providerSchema = z.enum(provider.enumValues);
const llmProviderSchema = z.enum(llmProvider.enumValues);

export async function saveProviderKey(_prev: SaveActionState, formData: FormData): Promise<SaveActionState> {
  const user = await requireUser();
  const which = providerSchema.safeParse(formData.get("provider"));
  if (!which.success) return { error: "Unknown provider." };
  const key = formString(formData, "key").trim();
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

export async function setActiveLlmProvider(_prev: SaveActionState, formData: FormData): Promise<SaveActionState> {
  const user = await requireUser();
  const which = llmProviderSchema.safeParse(formData.get("provider"));
  if (!which.success) return { error: "Unknown AI provider." };

  const result = await providerKeyStore.setActiveLlmProvider(user.id, which.data);
  if ("error" in result) return result;
  refresh();
  return { saved: true };
}

export async function deleteAccount(formData: FormData) {
  const user = await requireUser();
  if (normaliseEmail(formString(formData, "confirm")) !== normaliseEmail(user.email)) {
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
