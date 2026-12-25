"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

import { TargetRoleFields, type TargetRoleFieldValues } from "./target-role-fields";

type Props = {
  roleId: string;
  initial: TargetRoleFieldValues;
  hasLlmKey: boolean;
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  onCancel: () => void;
};

function DetailsFormActions({
  hasLlmKey,
  pending,
  onCancel,
}: {
  hasLlmKey: boolean;
  pending: boolean;
  onCancel: () => void;
}) {
  const { pending: formPending, data } = useFormStatus();
  const isPending = pending || formPending;
  const isReextracting = isPending && data?.get("reextract") === "1";

  return (
    <div className="row">
      <button className="primary" disabled={isPending}>
        {isPending && !isReextracting ? "Saving…" : "Save changes"}
      </button>
      {hasLlmKey && (
        <button name="reextract" value="1" disabled={isPending}>
          {isReextracting ? "Extracting…" : "Save & re-extract Role Brief"}
        </button>
      )}
      <button type="button" className="link-button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

/** Inline form for editing a Target Role's title, company, seniority level, and job description. */
export function TargetRoleDetailsForm({ roleId, initial, hasLlmKey, action, pending, error, onCancel }: Props) {
  const [fields, setFields] = useState<TargetRoleFieldValues>(initial);

  return (
    <form action={action} className="stack">
      <input type="hidden" name="roleId" value={roleId} />
      <TargetRoleFields values={fields} onChange={(patch) => setFields((prev) => ({ ...prev, ...patch }))} />
      {error && <p className="error">{error}</p>}
      <DetailsFormActions hasLlmKey={hasLlmKey} pending={pending} onCancel={onCancel} />
    </form>
  );
}
