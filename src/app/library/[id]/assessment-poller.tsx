"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import type { AssessmentState } from "@/lib/assessment/status";

const POLL_MS = 3000;
const MAX_BACKOFF_MS = 30_000;

/**
 * Watches a running assessment: checks its status every few seconds and refreshes the page
 * (re-rendering the server-side panel) as soon as it changes. Pauses while the tab is hidden,
 * backs off on consecutive failures, and cancels any in-flight request on unmount. Renders nothing.
 */
export function AssessmentPoller({ recordingId, status }: { recordingId: string; status: AssessmentState["status"] }) {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;

    const clearScheduled = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      controller?.abort();
      controller = null;
    };

    const nextDelay = () => Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);

    const schedule = () => {
      if (stopped || document.hidden) return;
      timer = setTimeout(poll, nextDelay());
    };

    async function poll() {
      timer = undefined;
      if (stopped || document.hidden) return;
      const current = new AbortController();
      controller = current;
      try {
        const res = await fetch(`/api/recordings/${recordingId}/assessment`, {
          cache: "no-store",
          signal: current.signal,
        });
        if (current.signal.aborted || stopped) return;
        if (res.ok) {
          failures = 0;
          const latest = (await res.json()) as { status: string };
          if (!stopped && latest.status !== status) {
            stopped = true;
            router.refresh();
            return;
          }
        } else {
          failures += 1;
        }
      } catch {
        if (current.signal.aborted || stopped) return;
        failures += 1;
      } finally {
        if (controller === current) controller = null;
      }
      schedule();
    }

    const onVisibilityChange = () => {
      if (stopped) return;
      if (document.hidden) {
        clearScheduled();
      } else if (timer === undefined && controller === null) {
        schedule();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    schedule();

    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearScheduled();
    };
  }, [recordingId, status, router]);

  return null;
}
