"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import {
  createTargetRole,
  deleteTargetRole,
  reextractTargetRoleBrief,
  saveSpeakerProfile,
  updateTargetRole,
} from "@/lib/roles";
import { type RoleBrief, roleBriefSchema, speakerProfileInputSchema, targetRoleInputSchema } from "@/lib/roles/types";

function formField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function parseOptionalRoleBrief(
  formData: FormData,
): { ok: true; value: RoleBrief | null | undefined } | { ok: false; error: string } {
  const raw = formData.get("roleBrief");
  if (raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "string") return { ok: false, error: "Invalid Role Brief data." };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (trimmed === "null") return { ok: true, value: null };

  let decoded: unknown;
  try {
    decoded = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Invalid Role Brief format." };
  }

  const parsed = roleBriefSchema.safeParse(decoded);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid Role Brief." };
  }
  return { ok: true, value: parsed.data };
}

export type ProfileActionState = { saved?: boolean; error?: string } | undefined;

export async function saveProfileAction(_prev: ProfileActionState, formData: FormData): Promise<ProfileActionState> {
  const user = await requireUser();
  const parsed = speakerProfileInputSchema.safeParse({ resumeText: formField(formData, "resumeText") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Couldn't save your profile." };
  }

  await saveSpeakerProfile(user.id, parsed.data.resumeText);
  refresh();
  return { saved: true };
}

export type TargetRoleActionState =
  | {
      saved?: boolean;
      roleId?: string;
      extracted?: boolean;
      extractionError?: string;
      error?: string;
    }
  | undefined;

export async function createTargetRoleAction(
  _prev: TargetRoleActionState,
  formData: FormData,
): Promise<TargetRoleActionState> {
  const user = await requireUser();

  const parsed = targetRoleInputSchema.safeParse({
    title: formField(formData, "title"),
    company: formField(formData, "company"),
    seniorityLevel: formField(formData, "seniorityLevel"),
    jobDescription: formField(formData, "jobDescription"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the role details and try again." };
  }

  const brief = parseOptionalRoleBrief(formData);
  if (!brief.ok) return { error: brief.error };

  const result = await createTargetRole(user.id, parsed.data, {
    ...(brief.value !== undefined ? { roleBrief: brief.value } : {}),
  });
  refresh();
  return {
    saved: true,
    roleId: result.role.id,
    extracted: result.extracted,
    ...(result.extractionError ? { extractionError: result.extractionError } : {}),
  };
}

export async function updateTargetRoleAction(
  _prev: TargetRoleActionState,
  formData: FormData,
): Promise<TargetRoleActionState> {
  const user = await requireUser();
  const roleId = z.uuid().safeParse(formData.get("roleId"));
  if (!roleId.success) return { error: "Target Role not found." };

  const parsed = targetRoleInputSchema.safeParse({
    title: formField(formData, "title"),
    company: formField(formData, "company"),
    seniorityLevel: formField(formData, "seniorityLevel"),
    jobDescription: formField(formData, "jobDescription"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the role details and try again." };
  }

  const brief = parseOptionalRoleBrief(formData);
  if (!brief.ok) return { error: brief.error };

  const reextract = formField(formData, "reextract") === "1";

  const result = await updateTargetRole(user.id, roleId.data, parsed.data, {
    ...(brief.value !== undefined ? { roleBrief: brief.value } : {}),
    reextract,
  });
  if (!result) return { error: "Target Role not found." };

  refresh();
  return {
    saved: true,
    extracted: result.extracted,
    ...(result.extractionError ? { extractionError: result.extractionError } : {}),
  };
}

export async function reextractRoleBriefAction(
  _prev: TargetRoleActionState,
  formData: FormData,
): Promise<TargetRoleActionState> {
  const user = await requireUser();
  const roleId = z.uuid().safeParse(formData.get("roleId"));
  if (!roleId.success) return { error: "Target Role not found." };

  const result = await reextractTargetRoleBrief(user.id, roleId.data);
  if (!result) return { error: "Target Role not found." };

  if (result.extracted) refresh();
  return {
    saved: result.extracted,
    extracted: result.extracted,
    ...(result.extractionError ? { extractionError: result.extractionError } : {}),
  };
}

export async function deleteTargetRoleAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const roleId = z.uuid().safeParse(formData.get("roleId"));
  if (!roleId.success) return;

  const deleted = await deleteTargetRole(user.id, roleId.data);
  if (deleted) refresh();
}
