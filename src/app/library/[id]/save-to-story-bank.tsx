"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";

import { prepareStoryDraftAction, promoteRecordingToStoryAction } from "@/app/stories/actions";
import { COMPETENCIES, type CompetencyId } from "@/lib/competencies";
import {
  STORY_LIMITS,
  STORY_READINESS_IDS,
  STORY_READINESS_LABELS,
  type StoryInput,
  type StoryReadiness,
} from "@/lib/stories/constants";

import { DrawerCloseButton, useDrawer } from "./drawer";

type LinkedStory = { id: string; title: string };

type Props = {
  recordingId: string;
  story: LinkedStory | null;
};

export function SaveToStoryBank({ recordingId, story }: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const drawer = useDrawer<StoryInput>(() => triggerRef.current?.focus());

  if (story) {
    return (
      <Link href={`/stories/${story.id}`} className="button">
        Story: {story.title}
      </Link>
    );
  }

  async function handleOpen() {
    setLoading(true);
    setPrepareError(null);
    try {
      const result = await prepareStoryDraftAction(recordingId);
      if ("error" in result) {
        setPrepareError(result.error);
        return;
      }
      drawer.open(result.draft);
    } catch {
      setPrepareError("Couldn't prepare a story draft right now. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button ref={triggerRef} type="button" className="button" onClick={handleOpen} disabled={loading}>
        {loading ? "Preparing draft…" : "Save to Story Bank"}
      </button>
      {prepareError && (
        <p className="error" role="alert">
          {prepareError}
        </p>
      )}
      {drawer.value && (
        <dialog
          {...drawer.dialogProps}
          className="drawer story-promote-drawer"
          aria-labelledby="save-to-story-bank-heading"
        >
          <div className="drawer-body stack">
            <div className="drawer-header">
              <h2 id="save-to-story-bank-heading">Save to Story Bank</h2>
              <DrawerCloseButton onClick={drawer.close} />
            </div>
            <p className="muted">
              Review and edit this pre-filled STAR draft before saving. Once saved, this recording will be linked to the
              new Story.
            </p>
            <PromoteStoryForm recordingId={recordingId} draft={drawer.value} onCancel={drawer.close} />
          </div>
        </dialog>
      )}
    </>
  );
}

function PromoteStoryForm({
  recordingId,
  draft,
  onCancel,
}: {
  recordingId: string;
  draft: StoryInput;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(draft.title);
  const [readiness, setReadiness] = useState<StoryReadiness>(draft.readiness);
  const [competencies, setCompetencies] = useState<Set<CompetencyId>>(() => new Set(draft.competencies));
  const [situation, setSituation] = useState(draft.situation);
  const [task, setTask] = useState(draft.task);
  const [actionNotes, setActionNotes] = useState(draft.action);
  const [result, setResult] = useState(draft.result);

  const [state, action, pending] = useActionState(promoteRecordingToStoryAction, undefined);

  function toggleCompetency(id: CompetencyId) {
    setCompetencies((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <form action={action} className="stack">
      <input type="hidden" name="recordingId" value={recordingId} />

      <label>
        Title
        <input
          name="title"
          required
          maxLength={STORY_LIMITS.title}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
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
        <p className="muted">Suggested from this recording — adjust the tags to match what the story proves.</p>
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
        <h3>Core STAR notes</h3>
        <label>
          Situation
          <textarea
            name="situation"
            maxLength={STORY_LIMITS.note}
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
          />
        </label>

        <label>
          Task
          <textarea name="task" maxLength={STORY_LIMITS.note} value={task} onChange={(e) => setTask(e.target.value)} />
        </label>

        <label>
          Action
          <textarea
            name="action"
            maxLength={STORY_LIMITS.note}
            value={actionNotes}
            onChange={(e) => setActionNotes(e.target.value)}
          />
        </label>

        <label>
          Result
          <textarea
            name="result"
            maxLength={STORY_LIMITS.note}
            value={result}
            onChange={(e) => setResult(e.target.value)}
          />
        </label>
      </div>

      {state?.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}

      <div className="row">
        <button className="primary" disabled={pending}>
          {pending ? "Saving…" : "Save to Story Bank"}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
