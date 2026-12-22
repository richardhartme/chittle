"use client";

import type { FormEvent } from "react";

import { deleteRecording } from "@/app/library/actions";

export function DeleteForm({ recordingId }: { recordingId: string }) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Delete this recording? You can't undo this.")) {
      event.preventDefault();
    }
  }

  return (
    <section className="card" aria-label="Delete recording">
      <form action={deleteRecording} onSubmit={onSubmit}>
        <input type="hidden" name="recordingId" value={recordingId} />
        <button className="danger">Delete recording</button>
      </form>
    </section>
  );
}
