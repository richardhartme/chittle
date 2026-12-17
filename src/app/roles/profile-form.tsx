"use client";

import { useActionState, useState } from "react";

import { RESUME_MAX_LENGTH } from "@/lib/roles/types";

import { saveProfileAction } from "./actions";

type Props = {
  initialResumeText: string;
};

export function ProfileForm({ initialResumeText }: Props) {
  const [resumeText, setResumeText] = useState(initialResumeText);
  const [state, action, pending] = useActionState(saveProfileAction, undefined);

  return (
    <form action={action} className="card stack">
      <div>
        <h2>Speaker profile</h2>
        <p className="muted">
          Paste your Resume / Background once in plain text or Markdown. It stays private to your account and calibrates
          role-tailored questions and assessments.
        </p>
      </div>
      <label>
        Resume / Background
        <textarea
          name="resumeText"
          rows={6}
          maxLength={RESUME_MAX_LENGTH}
          value={resumeText}
          onChange={(event) => setResumeText(event.target.value)}
          placeholder="Paste your CV, career highlights, scope, or key projects…"
        />
      </label>
      {state?.error && <p className="error">{state.error}</p>}
      <div className="row">
        <button className="primary" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </button>
        {state?.saved && !pending && <span className="muted">Profile saved.</span>}
      </div>
    </form>
  );
}
