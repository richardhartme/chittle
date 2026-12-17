"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import type { Story } from "@/db/schema";
import { COMPETENCIES, type CompetencyId } from "@/lib/competencies";
import {
  STORY_LIMITS,
  STORY_READINESS_IDS,
  STORY_READINESS_LABELS,
  type StoryReadiness,
} from "@/lib/stories/constants";

import { createStoryAction, updateStoryAction } from "./actions";

type Props =
  | {
      mode: "create";
      initialCompetencies?: readonly CompetencyId[];
    }
  | {
      mode: "edit";
      story: Story;
    };

export function StoryForm(props: Props) {
  const isEdit = props.mode === "edit";
  const story = isEdit ? props.story : null;

  const [title, setTitle] = useState(story?.title ?? "");
  const [readiness, setReadiness] = useState<StoryReadiness>(story?.readiness ?? "draft");
  const [competencies, setCompetencies] = useState<Set<CompetencyId>>(
    () => new Set(isEdit ? props.story.competencies : (props.initialCompetencies ?? [])),
  );
  const [situation, setSituation] = useState(story?.situation ?? "");
  const [task, setTask] = useState(story?.task ?? "");
  const [actionNotes, setActionNotes] = useState(story?.action ?? "");
  const [result, setResult] = useState(story?.result ?? "");

  const [state, action, pending] = useActionState(isEdit ? updateStoryAction : createStoryAction, undefined);

  function toggleCompetency(id: CompetencyId) {
    setCompetencies((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <form action={action} className="card stack">
      {story && <input type="hidden" name="storyId" value={story.id} />}

      <label>
        Title
        <input
          name="title"
          required
          maxLength={STORY_LIMITS.title}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Migrating billing without downtime"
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
        <p className="muted">Tag the interview competencies this story demonstrates.</p>
        <div className="competency-grid">
          {COMPETENCIES.map((competency) => (
            <label key={competency.id} className="competency-option">
              <input
                type="checkbox"
                name="competencies"
                value={competency.id}
                aria-label={competency.label}
                checked={competencies.has(competency.id)}
                onChange={() => toggleCompetency(competency.id)}
              />
              <span>
                <strong>{competency.label}</strong>
                <span className="muted">{competency.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="stack">
        <h2>Core STAR notes</h2>
        <p className="muted">
          Keep these as short bullet notes of the core facts — not a script — so you can adapt the story to any question
          angle.
        </p>

        <label>
          Situation
          <textarea
            name="situation"
            maxLength={STORY_LIMITS.note}
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            placeholder="Context, stakes, and why it mattered"
          />
        </label>

        <label>
          Task
          <textarea
            name="task"
            maxLength={STORY_LIMITS.note}
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="Your specific responsibility or goal"
          />
        </label>

        <label>
          Action
          <textarea
            name="action"
            maxLength={STORY_LIMITS.note}
            value={actionNotes}
            onChange={(e) => setActionNotes(e.target.value)}
            placeholder="The key steps and trade-offs you drove personally"
          />
        </label>

        <label>
          Result
          <textarea
            name="result"
            maxLength={STORY_LIMITS.note}
            value={result}
            onChange={(e) => setResult(e.target.value)}
            placeholder="Measurable outcomes, impact, and what you learned"
          />
        </label>
      </div>

      {state?.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      {state?.saved && (
        <p className="story-saved" role="status">
          Saved.
        </p>
      )}

      <div className="row">
        <button className="primary" disabled={pending}>
          {pending ? "Saving…" : isEdit ? "Save changes" : "Create story"}
        </button>
        {!isEdit && (
          <Link href="/stories" className="button">
            Cancel
          </Link>
        )}
      </div>
    </form>
  );
}
