import { after } from "next/server";

import { getActiveLlmProviderKey, getProviderKey } from "@/lib/provider-keys";

import { claimAssessment } from "./claim";
import { runAssessment } from "./run";

type StartResult = "started" | "already-running" | "missing-keys";

/**
 * Starts assessing a recording in the background, after the response is sent (see ADR 0003). Used by
 * upload, Assess and Retry. Decrypts only Deepgram and the speaker's active AI provider key
 * (ADR 0002), and does nothing if either is missing/unreadable or an assessment is already running.
 */
export async function startAssessment(recording: { id: string; userId: string }): Promise<StartResult> {
  const [deepgram, llm] = await Promise.all([
    getProviderKey(recording.userId, "deepgram"),
    getActiveLlmProviderKey(recording.userId),
  ]);
  if (deepgram.status !== "ok" || llm.status !== "ok") return "missing-keys";

  const claimedAt = await claimAssessment(recording.id);
  if (!claimedAt) return "already-running";
  after(() =>
    runAssessment(recording.id, claimedAt, {
      deepgram: deepgram.key,
      llm: { provider: llm.provider, key: llm.key },
    }),
  );
  return "started";
}
