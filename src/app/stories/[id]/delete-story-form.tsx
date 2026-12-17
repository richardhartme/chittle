"use client";

import type { FormEvent } from "react";

import { deleteStoryAction } from "../actions";

export function DeleteStoryForm({ storyId }: { storyId: string }) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Delete this story? You can't undo this.")) {
      event.preventDefault();
    }
  }

  return (
    <section className="card" aria-label="Delete story">
      <form action={deleteStoryAction} onSubmit={onSubmit}>
        <input type="hidden" name="storyId" value={storyId} />
        <button className="danger">Delete story</button>
      </form>
    </section>
  );
}
