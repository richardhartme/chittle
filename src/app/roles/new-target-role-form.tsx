"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";

import {
  COMPANY_MAX_LENGTH,
  JOB_DESCRIPTION_MAX_LENGTH,
  SENIORITY_MAX_LENGTH,
  SENIORITY_SUGGESTIONS,
  TITLE_MAX_LENGTH,
} from "@/lib/roles/types";

import { createTargetRoleAction, type TargetRoleActionState } from "./actions";

type Props = {
  hasAnthropicKey: boolean;
};

export function NewTargetRoleForm({ hasAnthropicKey }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: TargetRoleActionState, formData: FormData) => {
    const result = await createTargetRoleAction(prev, formData);
    if (result?.saved) formRef.current?.reset();
    return result;
  }, undefined);

  return (
    <form ref={formRef} action={action} className="card stack">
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

      <div className="role-form-grid">
        <label>
          Job title
          <input name="title" maxLength={TITLE_MAX_LENGTH} placeholder="e.g. Staff Platform Engineer" required />
        </label>
        <label>
          Company (optional)
          <input name="company" maxLength={COMPANY_MAX_LENGTH} placeholder="e.g. Acme" />
        </label>
        <label>
          Seniority level
          <input
            name="seniorityLevel"
            list="seniority-suggestions"
            maxLength={SENIORITY_MAX_LENGTH}
            placeholder="e.g. Senior, Staff, L5"
            required
          />
          <datalist id="seniority-suggestions">
            {SENIORITY_SUGGESTIONS.map((level) => (
              <option key={level} value={level} />
            ))}
          </datalist>
        </label>
      </div>

      <label>
        Job description
        <textarea
          name="jobDescription"
          rows={6}
          maxLength={JOB_DESCRIPTION_MAX_LENGTH}
          placeholder="Paste the job description in plain text or Markdown…"
          required
        />
      </label>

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
              : "Save target role"}
        </button>
        {state?.saved && !state.extractionError && !pending && (
          <span className="muted">{state.extracted ? "Saved with extracted Role Brief." : "Target Role saved."}</span>
        )}
      </div>
    </form>
  );
}
