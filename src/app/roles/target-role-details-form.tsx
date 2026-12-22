"use client";

import { useState } from "react";

import { TargetRoleFields } from "./target-role-fields";

type Props = {
  roleId: string;
  initial: {
    title: string;
    company: string;
    seniorityLevel: string;
    jobDescription: string;
  };
  hasAnthropicKey: boolean;
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  onCancel: () => void;
};

/** Inline form for editing a Target Role's title, company, seniority level, and job description. */
export function TargetRoleDetailsForm({ roleId, initial, hasAnthropicKey, action, pending, error, onCancel }: Props) {
  const [title, setTitle] = useState(initial.title);
  const [company, setCompany] = useState(initial.company);
  const [seniorityLevel, setSeniorityLevel] = useState(initial.seniorityLevel);
  const [jobDescription, setJobDescription] = useState(initial.jobDescription);
  const [submitIntent, setSubmitIntent] = useState<"save" | "reextract">("save");

  return (
    <form action={action} className="stack">
      <input type="hidden" name="roleId" value={roleId} />
      <TargetRoleFields
        title={title}
        onTitleChange={setTitle}
        company={company}
        onCompanyChange={setCompany}
        seniorityLevel={seniorityLevel}
        onSeniorityLevelChange={setSeniorityLevel}
        jobDescription={jobDescription}
        onJobDescriptionChange={setJobDescription}
      />
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" disabled={pending} onClick={() => setSubmitIntent("save")}>
          {pending && submitIntent === "save" ? "Saving…" : "Save changes"}
        </button>
        {hasAnthropicKey && (
          <button name="reextract" value="1" disabled={pending} onClick={() => setSubmitIntent("reextract")}>
            {pending && submitIntent === "reextract" ? "Extracting…" : "Save & re-extract Role Brief"}
          </button>
        )}
        <button type="button" className="link-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
