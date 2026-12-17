"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";

import { prepareStoryDraftAction, promoteRecordingToStoryAction } from "@/app/stories/actions";
import { StoryFields } from "@/app/stories/story-fields";
import type { StoryInput } from "@/lib/stories/constants";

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
  const [state, action, pending] = useActionState(promoteRecordingToStoryAction, undefined);

  return (
    <form action={action} className="stack">
      <input type="hidden" name="recordingId" value={recordingId} />

      <StoryFields
        initialValues={draft}
        competenciesHint="Suggested from this recording — adjust the tags to match what the story proves."
        notesHeadingLevel="h3"
      />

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
