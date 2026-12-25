"use client";

import { useState } from "react";

import { assessRecording } from "@/app/library/actions";
import { SubmitButton } from "@/components/submit-button";
import { SCORING_VERSION } from "@/lib/assessment/version";

/**
 * Near the foot of a recording's page, above Delete, once its assessment is done: labels one made with an older scoring version (or none recorded),
 * since re-assessing it adds newer features, and offers Re-assess behind an inline confirmation that
 * explains the cost.
 */
export function ReassessPanel({
  recordingId,
  scoringVersion,
  canReassess,
  providerLabel,
}: {
  recordingId: string;
  scoringVersion: number | null;
  canReassess: boolean;
  providerLabel?: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const outdated = scoringVersion === null || scoringVersion < SCORING_VERSION;
  if (!outdated && !canReassess) return null;

  const keyLabel = providerLabel ?? "AI provider";

  return (
    <section className="card stack" aria-label="Re-assess">
      {outdated && <p className="muted">Assessed with an older scoring version</p>}
      {canReassess &&
        (confirming ? (
          <form action={assessRecording} className="stack">
            <input type="hidden" name="recordingId" value={recordingId} />
            <p>This re-runs the assessment on your {keyLabel} key and replaces the current results.</p>
            <div className="row">
              <SubmitButton className="primary" label="Re-assess" pendingLabel="Starting…" />
              <button type="button" className="link-button" onClick={() => setConfirming(false)} autoFocus>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div>
            <button type="button" onClick={() => setConfirming(true)}>
              Re-assess
            </button>
          </div>
        ))}
    </section>
  );
}
