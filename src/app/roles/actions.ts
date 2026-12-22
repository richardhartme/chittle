"use server";

import { refresh } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { formString, isUuid, type SaveActionState } from "@/lib/forms";
import {
  createTargetRole,
  deleteTargetRole,
  reextractTargetRoleBrief,
  saveSpeakerProfile,
  updateRoleBrief,
  updateTargetRole,
} from "@/lib/roles";
import {
  parseOptionalRoleBrief,
  parseRoleBrief,
  parseTargetRoleFormData,
  speakerProfileInputSchema,
} from "@/lib/roles/types";

export async function saveProfileAction(_prev: SaveActionState, formData: FormData): Promise<SaveActionState> {
  const user = await requireUser();
  const parsed = speakerProfileInputSchema.safeParse({ resumeText: formString(formData, "resumeText") });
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

  const parsed = parseTargetRoleFormData(formData);
  if (!parsed.success) return { error: parsed.error };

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
  const roleId = formData.get("roleId");
  if (!isUuid(roleId)) return { error: "Target Role not found." };

  const parsed = parseTargetRoleFormData(formData);
  if (!parsed.success) return { error: parsed.error };

  const brief = parseOptionalRoleBrief(formData);
  if (!brief.ok) return { error: brief.error };

  const reextract = formString(formData, "reextract") === "1";

  const result = await updateTargetRole(user.id, roleId, parsed.data, {
    ...(brief.value !== undefined ? { roleBrief: brief.value } : {}),
    reextract,
  });
  if (!result) return { error: "Target Role not found." };

  if (result.conflict) {
    return {
      saved: false,
      extracted: false,
      ...(result.extractionError ? { extractionError: result.extractionError } : {}),
    };
  }

  refresh();
  return {
    saved: true,
    extracted: result.extracted,
    ...(result.extractionError ? { extractionError: result.extractionError } : {}),
  };
}

export async function updateRoleBriefAction(_prev: SaveActionState, formData: FormData): Promise<SaveActionState> {
  const user = await requireUser();
  const roleId = formData.get("roleId");
  if (!isUuid(roleId)) return { error: "Target Role not found." };

  const brief = parseRoleBrief(formData);
  if (!brief.ok) return { error: brief.error };

  const updated = await updateRoleBrief(user.id, roleId, brief.value);
  if (!updated) return { error: "Target Role not found." };

  refresh();
  return { saved: true };
}

export async function reextractRoleBriefAction(
  _prev: TargetRoleActionState,
  formData: FormData,
): Promise<TargetRoleActionState> {
  const user = await requireUser();
  const roleId = formData.get("roleId");
  if (!isUuid(roleId)) return { error: "Target Role not found." };

  const result = await reextractTargetRoleBrief(user.id, roleId);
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
  const roleId = formData.get("roleId");
  if (!isUuid(roleId)) return;

  const deleted = await deleteTargetRole(user.id, roleId);
  if (deleted) refresh();
}
