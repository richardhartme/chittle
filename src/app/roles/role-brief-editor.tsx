"use client";

import { useActionState, useState } from "react";

import type { CompetencyId } from "@/lib/competencies";
import type { SaveActionState } from "@/lib/forms";
import {
  MAX_BRIEF_COMPETENCIES,
  type RoleBrief,
  type RoleBriefCompetency,
  SENIORITY_MAX_LENGTH,
  SUMMARY_MAX_LENGTH,
} from "@/lib/roles/types";

import { updateRoleBriefAction } from "./actions";
import { BriefCompetencyList } from "./brief-competency-list";
import { CompetencyPicker } from "./competency-picker";

type Props = {
  roleId: string;
  defaultSeniorityLevel: string;
  initialBrief: RoleBrief | null;
  onDone: () => void;
};

export function RoleBriefEditor({ roleId, defaultSeniorityLevel, initialBrief, onDone }: Props) {
  const [seniorityLevel, setSeniorityLevel] = useState(initialBrief?.seniorityLevel ?? defaultSeniorityLevel);
  const [summary, setSummary] = useState(initialBrief?.summary ?? "");
  const [competencies, setCompetencies] = useState<RoleBriefCompetency[]>(initialBrief?.competencies ?? []);
  const [clientError, setClientError] = useState<string | null>(null);

  const [state, action, pending] = useActionState(async (prev: SaveActionState, formData: FormData) => {
    formData.set(
      "roleBrief",
      JSON.stringify({
        seniorityLevel: seniorityLevel.trim(),
        competencies: competencies.map((c) => ({ competencyId: c.competencyId, barNote: c.barNote.trim() })),
        ...(summary.trim() ? { summary: summary.trim() } : {}),
      }),
    );
    const result = await updateRoleBriefAction(prev, formData);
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

        <CompetencyPicker
          selectedIds={selectedIds}
          atLimit={atLimit}
          onAdd={addCompetency}
          onRemove={removeCompetency}
        />

        <BriefCompetencyList
          competencies={competencies}
          onMove={moveCompetency}
          onRemove={removeCompetency}
          onUpdateBarNote={updateBarNote}
        />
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
