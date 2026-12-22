"use client";

import { useEffect, useState } from "react";

import { formatDuration } from "@/lib/format";
import type { SpeakSeconds } from "@/lib/practice";

/** How long the timer flashes at zero before it switches to counting overtime. */
const FLASH_MS = 3000;

/**
 * Counts the speaking time down, then flashes at zero and counts the overtime. With no time limit
 * it counts up instead. It never stops the recording: the speaker decides when they've finished.
 */
export function SpeakingTimer({ startedAt, speakSeconds }: { startedAt: number; speakSeconds: SpeakSeconds }) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
    return () => clearInterval(timer);
  }, [startedAt]);

  if (speakSeconds === null) {
    return (
      <p role="timer" className="countdown">
        <span className="rec-dot" aria-label="Recording" />
        {formatDuration(Math.floor(elapsedMs / 1000))}
      </p>
    );
  }

  const overMs = elapsedMs - speakSeconds * 1000;
  const flashing = overMs >= 0 && overMs < FLASH_MS;
  const overtime = overMs >= FLASH_MS;

  let display: string;
  if (overMs < 0) display = formatDuration(Math.ceil(-overMs / 1000));
  else if (flashing) display = formatDuration(0);
  else display = `+${formatDuration(Math.floor(overMs / 1000))}`;

  return (
    <>
      <p role="timer" className={["countdown", flashing && "flash", overtime && "overtime"].filter(Boolean).join(" ")}>
        <span className="rec-dot" aria-label="Recording" />
        {display}
      </p>
      {overMs >= 0 && <p className="muted">Time&apos;s up. Finish your point, then stop and save.</p>}
    </>
  );
}
