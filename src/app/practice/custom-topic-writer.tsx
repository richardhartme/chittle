"use client";

import type { FormEvent } from "react";

import { CUSTOM_TOPIC_LENGTH } from "@/lib/practice";

type Props = {
  text: string;
  onTextChange: (text: string) => void;
  saving: boolean;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
};

/** Inline form for creating a private custom interview question in the chosen Category. */
export function CustomTopicWriter({ text, onTextChange, saving, busy, onSubmit, onCancel }: Props) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="stack" onSubmit={handleSubmit}>
      <label>
        Your question
        <input
          type="text"
          value={text}
          maxLength={CUSTOM_TOPIC_LENGTH.max}
          placeholder="Tell me about a time you disagreed with a technical or product decision"
          autoFocus
          onChange={(event) => onTextChange(event.target.value)}
        />
      </label>
      <div className="row">
        <button type="submit" disabled={busy || text.trim().length < CUSTOM_TOPIC_LENGTH.min}>
          {saving ? "Saving…" : "Use this question"}
        </button>
        <button type="button" className="link-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
