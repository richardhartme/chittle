"use client";

import Link from "next/link";
import { useActionState } from "react";

import { StoryFields } from "@/components/story-fields";
import type { Story } from "@/db/schema";
import type { CompetencyId } from "@/lib/competencies";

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
  const [state, action, pending] = useActionState(isEdit ? updateStoryAction : createStoryAction, undefined);

  return (
    <form action={action} className="card stack">
      {story && <input type="hidden" name="storyId" value={story.id} />}

      <StoryFields
        initialValues={
          isEdit
            ? {
                title: props.story.title,
                readiness: props.story.readiness,
                competencies: props.story.competencies,
                situation: props.story.situation,
                task: props.story.task,
                action: props.story.action,
                result: props.story.result,
              }
            : { competencies: [...(props.initialCompetencies ?? [])] }
        }
        competenciesHint="Tag the interview competencies this story demonstrates."
        notesHeadingLevel="h2"
        notesHint="Keep these as short bullet notes of the core facts — not a script — so you can adapt the story to any question angle."
        showPlaceholders
      />

      {state?.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      {state?.saved && !pending && (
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
