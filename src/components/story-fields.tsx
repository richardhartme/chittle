"use client";

import { useId, useState } from "react";

import { COMPETENCIES, type CompetencyId } from "@/lib/competencies";
import {
  STORY_LIMITS,
  STORY_READINESS_IDS,
  STORY_READINESS_LABELS,
  type StoryInput,
  type StoryReadiness,
} from "@/lib/stories/constants";

type StoryFieldsProps = {
  initialValues?: Partial<StoryInput>;
  competenciesHint: string;
  notesHeadingLevel?: "h2" | "h3";
  notesHint?: string;
  showPlaceholders?: boolean;
};

export function StoryFields({
  initialValues,
  competenciesHint,
  notesHeadingLevel = "h2",
  notesHint,
  showPlaceholders = false,
}: StoryFieldsProps) {
  const idPrefix = useId();
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [readiness, setReadiness] = useState<StoryReadiness>(initialValues?.readiness ?? "draft");
  const [competencies, setCompetencies] = useState<Set<CompetencyId>>(() => new Set(initialValues?.competencies ?? []));
  const [situation, setSituation] = useState(initialValues?.situation ?? "");
  const [task, setTask] = useState(initialValues?.task ?? "");
  const [actionNotes, setActionNotes] = useState(initialValues?.action ?? "");
  const [result, setResult] = useState(initialValues?.result ?? "");

  function toggleCompetency(id: CompetencyId) {
    setCompetencies((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const NotesHeading = notesHeadingLevel;

  return (
    <>
      <label>
        Title
        <input
          name="title"
          required
          maxLength={STORY_LIMITS.title}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={showPlaceholders ? "e.g. Migrating billing without downtime" : undefined}
        />
      </label>

      <label>
        Readiness
        <select name="readiness" value={readiness} onChange={(e) => setReadiness(e.target.value as StoryReadiness)}>
          {STORY_READINESS_IDS.map((status) => (
            <option key={status} value={status}>
              {STORY_READINESS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="choices stack">
        <legend>Competencies</legend>
        <p className="muted">{competenciesHint}</p>
        <div className="competency-grid">
          {COMPETENCIES.map((competency) => {
            const labelId = `${idPrefix}-${competency.id}-label`;
            const descriptionId = `${idPrefix}-${competency.id}-desc`;
            return (
              <label key={competency.id} className="competency-option">
                <input
                  type="checkbox"
                  name="competencies"
                  value={competency.id}
                  aria-labelledby={labelId}
                  aria-describedby={descriptionId}
                  checked={competencies.has(competency.id)}
                  onChange={() => toggleCompetency(competency.id)}
                />
                <span>
                  <strong id={labelId}>{competency.label}</strong>
                  <span id={descriptionId} className="muted">
                    {competency.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="stack">
        <NotesHeading>Core STAR notes</NotesHeading>
        {notesHint && <p className="muted">{notesHint}</p>}

        <label>
          Situation
          <textarea
            name="situation"
            maxLength={STORY_LIMITS.note}
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            placeholder={showPlaceholders ? "Context, stakes, and why it mattered" : undefined}
          />
        </label>

        <label>
          Task
          <textarea
            name="task"
            maxLength={STORY_LIMITS.note}
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder={showPlaceholders ? "Your specific responsibility or goal" : undefined}
          />
        </label>

        <label>
          Action
          <textarea
            name="action"
            maxLength={STORY_LIMITS.note}
            value={actionNotes}
            onChange={(e) => setActionNotes(e.target.value)}
            placeholder={showPlaceholders ? "The key steps and trade-offs you drove personally" : undefined}
          />
        </label>

        <label>
          Result
          <textarea
            name="result"
            maxLength={STORY_LIMITS.note}
            value={result}
            onChange={(e) => setResult(e.target.value)}
            placeholder={showPlaceholders ? "Measurable outcomes, impact, and what you learned" : undefined}
          />
        </label>
      </div>
    </>
  );
}
