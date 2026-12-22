"use client";

import { useId } from "react";

import {
  COMPANY_MAX_LENGTH,
  JOB_DESCRIPTION_MAX_LENGTH,
  SENIORITY_MAX_LENGTH,
  SENIORITY_SUGGESTIONS,
  TITLE_MAX_LENGTH,
} from "@/lib/roles/types";

type Props = {
  title: string;
  onTitleChange: (value: string) => void;
  company: string;
  onCompanyChange: (value: string) => void;
  seniorityLevel: string;
  onSeniorityLevelChange: (value: string) => void;
  jobDescription: string;
  onJobDescriptionChange: (value: string) => void;
  showPlaceholders?: boolean;
};

/**
 * Shared Target Role input fields (Job title, Company, Seniority level, Job description) with
 * its own `useId()`-scoped `<datalist>` so multiple forms on the page have no hidden sibling coupling.
 */
export function TargetRoleFields({
  title,
  onTitleChange,
  company,
  onCompanyChange,
  seniorityLevel,
  onSeniorityLevelChange,
  jobDescription,
  onJobDescriptionChange,
  showPlaceholders = false,
}: Props) {
  const datalistId = useId();

  return (
    <>
      <div className="role-form-grid">
        <label>
          Job title
          <input
            name="title"
            value={title}
            onChange={(event) => onTitleChange(event.target.value)}
            maxLength={TITLE_MAX_LENGTH}
            placeholder={showPlaceholders ? "e.g. Staff Platform Engineer" : undefined}
            required
          />
        </label>
        <label>
          Company (optional)
          <input
            name="company"
            value={company}
            onChange={(event) => onCompanyChange(event.target.value)}
            maxLength={COMPANY_MAX_LENGTH}
            placeholder={showPlaceholders ? "e.g. Acme" : undefined}
          />
        </label>
        <label>
          Seniority level
          <input
            name="seniorityLevel"
            list={datalistId}
            value={seniorityLevel}
            onChange={(event) => onSeniorityLevelChange(event.target.value)}
            maxLength={SENIORITY_MAX_LENGTH}
            placeholder={showPlaceholders ? "e.g. Senior, Staff, L5" : undefined}
            required
          />
          <datalist id={datalistId}>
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
          value={jobDescription}
          onChange={(event) => onJobDescriptionChange(event.target.value)}
          maxLength={JOB_DESCRIPTION_MAX_LENGTH}
          placeholder={showPlaceholders ? "Paste the job description in plain text or Markdown…" : undefined}
          required
        />
      </label>
    </>
  );
}
