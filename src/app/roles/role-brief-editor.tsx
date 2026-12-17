"use client";

import { useActionState, useState } from "react";

import { COMPETENCIES, COMPETENCY_BY_ID, type CompetencyId } from "@/lib/competencies";
import {
  BAR_NOTE_MAX_LENGTH,
  MAX_BRIEF_COMPETENCIES,
  type RoleBrief,
  type RoleBriefCompetency,
  SENIORITY_MAX_LENGTH,
  SUMMARY_MAX_LENGTH,
} from "@/lib/roles/types";

import { type TargetRoleActionState, updateTargetRoleAction } from "./actions";

type Props = {
  roleId: string;
  roleDetails: {
    title: string;
    company: string | null;
    seniorityLevel: string;
    jobDescription: string;
  };
  initialBrief: RoleBrief | null;
  onDone: () => void;
};

export function RoleBriefEditor({ roleId, roleDetails, initialBrief, onDone }: Props) {
  const [seniorityLevel, setSeniorityLevel] = useState(initialBrief?.seniorityLevel ?? roleDetails.seniorityLevel);
  const [summary, setSummary] = useState(initialBrief?.summary ?? "");
  const [competencies, setCompetencies] = useState<RoleBriefCompetency[]>(initialBrief?.competencies ?? []);
  const [clientError, setClientError] = useState<string | null>(null);

  const [state, action, pending] = useActionState(async (prev: TargetRoleActionState, formData: FormData) => {
    const result = await updateTargetRoleAction(prev, formData);
    if (result?.saved) onDone();
    return result;
  }, undefined);

  const selectedIds = new Set(competencies.map((c) => c.competencyId));
  const atLimit = competencies.length >= MAX_BRIEF_COMPETENCIES;

  function addCompetency(id: CompetencyId) {
    if (selectedIds.has(id) || atLimit) return;
    setClientError(null);
    setCompetencies((prev) => [...prev, { competencyId: id, barNote: "" }]);
  }

  function removeCompetency(id: CompetencyId) {
    setCompetencies((prev) => prev.filter((item) => item.competencyId !== id));
  }

  function updateBarNote(id: CompetencyId, barNote: string) {
    setClientError(null);
    setCompetencies((prev) => prev.map((item) => (item.competencyId === id ? { ...item, barNote } : item)));
  }

  function moveCompetency(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= competencies.length) return;
    setCompetencies((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  const serialisedBrief = JSON.stringify({
    seniorityLevel: seniorityLevel.trim(),
    competencies: competencies.map((c) => ({ competencyId: c.competencyId, barNote: c.barNote.trim() })),
    ...(summary.trim() ? { summary: summary.trim() } : {}),
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (!seniorityLevel.trim()) {
      event.preventDefault();
      setClientError("Enter a seniority level.");
      return;
    }
    if (competencies.length === 0) {
      event.preventDefault();
      setClientError("Select at least one competency from the taxonomy.");
      return;
    }
    if (competencies.some((c) => !c.barNote.trim())) {
      event.preventDefault();
      setClientError("Enter a one-line bar note for each selected competency.");
      return;
    }
    setClientError(null);
  }

  return (
    <form action={action} onSubmit={handleSubmit} className="role-brief-editor stack">
      <input type="hidden" name="roleId" value={roleId} />
      <input type="hidden" name="title" value={roleDetails.title} />
      <input type="hidden" name="company" value={roleDetails.company ?? ""} />
      <input type="hidden" name="seniorityLevel" value={roleDetails.seniorityLevel} />
      <input type="hidden" name="jobDescription" value={roleDetails.jobDescription} />
      <input type="hidden" name="roleBrief" value={serialisedBrief} />

      <label>
        Brief seniority level
        <input
          value={seniorityLevel}
          onChange={(event) => setSeniorityLevel(event.target.value)}
          maxLength={SENIORITY_MAX_LENGTH}
          required
        />
      </label>

      <label>
        Summary (optional)
        <textarea
          rows={2}
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          maxLength={SUMMARY_MAX_LENGTH}
          placeholder="What is the hiring panel fundamentally selecting for?"
        />
      </label>

      <div className="stack">
        <div>
          <strong>
            Priority competencies ({competencies.length} / {MAX_BRIEF_COMPETENCIES})
          </strong>
          <p className="muted">Choose 4–6 competencies from the shared taxonomy and add a role-specific bar note.</p>
        </div>

        <div className="competency-picker">
          {COMPETENCIES.map((comp) => {
            const selected = selectedIds.has(comp.id);
            return (
              <button
                key={comp.id}
                type="button"
                className={selected ? "tag competency-chip selected" : "tag competency-chip"}
                disabled={!selected && atLimit}
                aria-label={selected ? `Remove ${comp.label}` : `Add ${comp.label}`}
                onClick={() => (selected ? removeCompetency(comp.id) : addCompetency(comp.id))}
              >
                {selected ? "✓ " : "+ "}
                {comp.label}
              </button>
            );
          })}
        </div>

        {competencies.length > 0 && (
          <ol className="brief-edit-list">
            {competencies.map((item, index) => {
              const meta = COMPETENCY_BY_ID[item.competencyId];
              return (
                <li key={item.competencyId} className="brief-edit-item stack">
                  <div className="row brief-edit-item-head">
                    <strong>{meta.label}</strong>
                    <div className="row">
                      <button
                        type="button"
                        className="link-button"
                        disabled={index === 0}
                        aria-label={`Move ${meta.label} up`}
                        onClick={() => moveCompetency(index, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        disabled={index === competencies.length - 1}
                        aria-label={`Move ${meta.label} down`}
                        onClick={() => moveCompetency(index, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`Remove ${meta.label} from brief`}
                        onClick={() => removeCompetency(item.competencyId)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <label>
                    <span className="sr-only">Bar note for {meta.label}</span>
                    <input
                      aria-label={`Bar note for ${meta.label}`}
                      value={item.barNote}
                      onChange={(event) => updateBarNote(item.competencyId, event.target.value)}
                      maxLength={BAR_NOTE_MAX_LENGTH}
                      placeholder={`What does "meets the bar" look like for ${meta.label}?`}
                      required
                    />
                  </label>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {(clientError || state?.error) && <p className="error">{clientError ?? state?.error}</p>}

      <div className="row">
        <button className="primary" disabled={pending}>
          {pending ? "Saving…" : "Save Role Brief"}
        </button>
        <button type="button" className="link-button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
