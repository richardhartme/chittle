"use client";

import type { FormEvent } from "react";

import { SubmitButton } from "./submit-button";

type Props = {
  action: (formData: FormData) => void | Promise<void>;
  fieldName: string;
  fieldValue: string;
  confirmMessage: string;
  label: string;
  pendingLabel?: string;
  /** When provided, wraps the form inside a card `<section aria-label={sectionLabel}>`. */
  sectionLabel?: string;
};

/**
 * Shared destructive-action form: prompts via `window.confirm` before submitting a hidden ID field
 * and disables the submit button while the server action is pending.
 */
export function ConfirmDeleteForm({
  action,
  fieldName,
  fieldValue,
  confirmMessage,
  label,
  pendingLabel = "Deleting…",
  sectionLabel,
}: Props) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm(confirmMessage)) {
      event.preventDefault();
    }
  }

  const form = (
    <form action={action} onSubmit={onSubmit}>
      <input type="hidden" name={fieldName} value={fieldValue} />
      <SubmitButton className="danger" label={label} pendingLabel={pendingLabel} />
    </form>
  );

  if (!sectionLabel) return form;
  return (
    <section className="card" aria-label={sectionLabel}>
      {form}
    </section>
  );
}
