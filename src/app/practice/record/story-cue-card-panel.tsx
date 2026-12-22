"use client";

import { useState } from "react";

import type { StoryCueCard } from "@/lib/practice";

const CUE_SECTIONS: readonly { key: "situation" | "task" | "action" | "result"; label: string }[] = [
  { key: "situation", label: "Situation" },
  { key: "task", label: "Task" },
  { key: "action", label: "Action" },
  { key: "result", label: "Result" },
];

/** Compact collapsible S/T/A/R cue card for an attached Story. Purely local state so toggling never interrupts media capture. */
export function StoryCueCardPanel({ story }: { story: StoryCueCard }) {
  const [showNotes, setShowNotes] = useState(true);
  const items = CUE_SECTIONS.map(({ key, label }) => ({ label, text: story[key].trim() })).filter(
    (item) => item.text.length > 0,
  );

  return (
    <section className="card stack cue-card" aria-label="Story cue card">
      <div className="cue-card-header">
        <div className="cue-card-title">
          <span className="tag">Cue card</span>
          <strong>{story.title}</strong>
        </div>
        <button
          type="button"
          className="cue-card-toggle"
          aria-expanded={showNotes}
          aria-controls="story-cue-notes"
          onClick={() => setShowNotes((open) => !open)}
        >
          {showNotes ? "Hide notes" : "Show notes"}
        </button>
      </div>
      {showNotes &&
        (items.length > 0 ? (
          <dl id="story-cue-notes" className="cue-card-notes">
            {items.map((item) => (
              <div key={item.label} className="cue-card-item">
                <dt>{item.label}</dt>
                <dd>{item.text}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p id="story-cue-notes" className="muted">
            No S/T/A/R notes saved for this story yet.
          </p>
        ))}
    </section>
  );
}
