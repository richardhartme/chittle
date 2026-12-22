"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { createTargetRoleAction, type TargetRoleActionState } from "./actions";
import { TargetRoleFields, type TargetRoleFieldValues } from "./target-role-fields";

type Props = {
  hasAnthropicKey: boolean;
};

const EMPTY_FIELDS: TargetRoleFieldValues = {
  title: "",
  company: "",
  seniorityLevel: "",
  jobDescription: "",
};

export function NewTargetRoleForm({ hasAnthropicKey }: Props) {
  const [fields, setFields] = useState<TargetRoleFieldValues>(EMPTY_FIELDS);

  const [state, action, pending] = useActionState(async (prev: TargetRoleActionState, formData: FormData) => {
    const result = await createTargetRoleAction(prev, formData);
    if (result?.saved) {
      setFields(EMPTY_FIELDS);
    }
    return result;
  }, undefined);

  return (
    <form action={action} className="card stack">
      <div>
        <h2>Add a Target Role</h2>
        {hasAnthropicKey ? (
          <p className="muted">
            Saving extracts an editable Role Brief (seniority, 4–6 priority competencies and bar notes) using your
            Anthropic key.
          </p>
        ) : (
          <p className="muted">
            No Anthropic key saved yet. You can still save Target Roles and fill in the Role Brief manually, or add a
            key on the <Link href="/account">Account</Link> page for automatic extraction.
          </p>
        )}
      </div>

      <TargetRoleFields
        values={fields}
        onChange={(patch) => setFields((prev) => ({ ...prev, ...patch }))}
        showPlaceholders
      />

      {state?.error && <p className="error">{state.error}</p>}
      {state?.extractionError && <p className="error">{state.extractionError}</p>}

      <div className="row">
        <button className="primary" disabled={pending}>
          {pending
            ? hasAnthropicKey
              ? "Extracting Role Brief…"
              : "Saving…"
            : hasAnthropicKey
              ? "Save & extract Role Brief"
              : "Save Target Role"}
        </button>
        {state?.saved && !state.extractionError && !pending && (
          <span className="muted">{state.extracted ? "Saved with extracted Role Brief." : "Target Role saved."}</span>
        )}
      </div>
    </form>
  );
}
