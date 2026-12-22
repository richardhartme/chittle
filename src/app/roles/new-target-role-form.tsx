"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { createTargetRoleAction, type TargetRoleActionState } from "./actions";
import { TargetRoleFields } from "./target-role-fields";

type Props = {
  hasAnthropicKey: boolean;
};

export function NewTargetRoleForm({ hasAnthropicKey }: Props) {
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [seniorityLevel, setSeniorityLevel] = useState("");
  const [jobDescription, setJobDescription] = useState("");

  const [state, action, pending] = useActionState(async (prev: TargetRoleActionState, formData: FormData) => {
    const result = await createTargetRoleAction(prev, formData);
    if (result?.saved) {
      setTitle("");
      setCompany("");
      setSeniorityLevel("");
      setJobDescription("");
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
        title={title}
        onTitleChange={setTitle}
        company={company}
        onCompanyChange={setCompany}
        seniorityLevel={seniorityLevel}
        onSeniorityLevelChange={setSeniorityLevel}
        jobDescription={jobDescription}
        onJobDescriptionChange={setJobDescription}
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
