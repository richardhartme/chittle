"use client";

import { useActionState, useState } from "react";

import { ConfirmDeleteForm } from "@/components/confirm-delete-form";
import type { TargetRole } from "@/db/schema";

import {
  deleteTargetRoleAction,
  reextractRoleBriefAction,
  type TargetRoleActionState,
  updateTargetRoleAction,
} from "./actions";
import { RoleBriefEditor } from "./role-brief-editor";
import { RoleBriefView } from "./role-brief-view";
import { TargetRoleDetailsForm } from "./target-role-details-form";

type Props = {
  role: TargetRole;
  hasAnthropicKey: boolean;
};

type Mode = "view" | "edit-details" | "edit-brief";

export function TargetRoleCard({ role, hasAnthropicKey }: Props) {
  const [mode, setMode] = useState<Mode>("view");
  const [notice, setNotice] = useState<string | null>(null);

  const [, detailsAction, detailsPending] = useActionState(async (prev: TargetRoleActionState, formData: FormData) => {
    setNotice(null);
    const result = await updateTargetRoleAction(prev, formData);
    if (result?.saved) {
      setNotice(result.extractionError ?? null);
      setMode("view");
    } else {
      setNotice(result?.error ?? result?.extractionError ?? null);
    }
    return result;
  }, undefined);

  const [, reextractAction, reextractPending] = useActionState(
    async (prev: TargetRoleActionState, formData: FormData) => {
      setNotice(null);
      const result = await reextractRoleBriefAction(prev, formData);
      setNotice(result?.error ?? result?.extractionError ?? null);
      return result;
    },
    undefined,
  );

  function switchMode(nextMode: Mode) {
    setNotice(null);
    setMode(nextMode);
  }

  const brief = role.roleBrief;

  return (
    <article className="card stack">
      <div className="role-card-header">
        <div>
          <h3>{role.title}</h3>
          <div className="row">
            {role.company && <span className="muted">{role.company}</span>}
            <span className="tag">{brief?.seniorityLevel ?? role.seniorityLevel}</span>
          </div>
        </div>
        {mode === "view" && (
          <div className="row">
            <button type="button" onClick={() => switchMode("edit-details")}>
              Edit details
            </button>
            <ConfirmDeleteForm
              action={deleteTargetRoleAction}
              fieldName="roleId"
              fieldValue={role.id}
              confirmMessage="Delete this Target Role? Your recordings will be kept."
              label="Delete"
            />
          </div>
        )}
      </div>

      {mode === "edit-details" && (
        <TargetRoleDetailsForm
          roleId={role.id}
          initial={{
            title: role.title,
            company: role.company ?? "",
            seniorityLevel: role.seniorityLevel,
            jobDescription: role.jobDescription,
          }}
          hasAnthropicKey={hasAnthropicKey}
          action={detailsAction}
          pending={detailsPending}
          error={notice ?? undefined}
          onCancel={() => switchMode("view")}
        />
      )}

      {mode === "edit-brief" && (
        <RoleBriefEditor
          roleId={role.id}
          defaultSeniorityLevel={role.seniorityLevel}
          initialBrief={brief}
          onDone={() => switchMode("view")}
        />
      )}

      {mode === "view" && (
        <RoleBriefView
          roleId={role.id}
          jobDescription={role.jobDescription}
          brief={brief}
          hasAnthropicKey={hasAnthropicKey}
          notice={notice}
          reextractAction={reextractAction}
          reextractPending={reextractPending}
          onEditBrief={() => switchMode("edit-brief")}
        />
      )}
    </article>
  );
}
