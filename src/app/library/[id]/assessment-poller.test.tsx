// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetNextMocks, router } from "@/test/next";

vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import { AssessmentPoller } from "./assessment-poller";

const refresh = router.refresh;
const fetch = vi.fn();

const replyWith = (status: string, error: string | null = null) =>
  fetch.mockResolvedValueOnce(Response.json({ status, error }));

/** Moves the clock past one 3-second poll and lets its request resolve. */
const tick = () => act(() => vi.advanceTimersByTimeAsync(3000));

beforeEach(async () => {
  await resetNextMocks();
  vi.useFakeTimers();
  fetch.mockReset();
  vi.stubGlobal("fetch", fetch);
});

afterEach(() => vi.useRealTimers());

describe("AssessmentPoller", () => {
  it("polls the status endpoint every 3 seconds without refreshing while nothing changes", async () => {
    replyWith("pending");
    replyWith("pending");
    render(<AssessmentPoller recordingId="rec-1" status="pending" />);

    expect(fetch).not.toHaveBeenCalled();
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/recordings/rec-1/assessment", expect.anything());
    await tick();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes the page once the status changes, and stops polling", async () => {
    replyWith("pending");
    replyWith("done");
    render(<AssessmentPoller recordingId="rec-1" status="pending" />);

    await tick();
    expect(refresh).not.toHaveBeenCalled();
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);

    await tick();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("backs off on consecutive failed requests and resets after a successful poll", async () => {
    fetch.mockRejectedValueOnce(new TypeError("offline"));
    fetch.mockRejectedValueOnce(new TypeError("offline"));
    replyWith("pending");
    replyWith("failed", "Deepgram rejected the key.");
    render(<AssessmentPoller recordingId="rec-1" status="pending" />);

    // First poll at 3s fails -> backoff to 6s.
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    await tick(); // +3s (total 6s since first poll? No, +3s since failure) -> still waiting
    expect(fetch).toHaveBeenCalledTimes(1);
    await tick(); // +6s -> second poll fires and fails -> backoff to 12s.
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(3000)); // +12s -> third poll succeeds (pending) -> resets to 3s.
    expect(fetch).toHaveBeenCalledTimes(3);

    await tick(); // +3s -> fourth poll sees "failed" and refreshes.
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stops polling and aborts any in-flight request when removed from the page", async () => {
    let capturedSignal: AbortSignal | undefined;
    fetch.mockImplementationOnce((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise(() => {});
    });

    const { unmount } = render(<AssessmentPoller recordingId="rec-1" status="pending" />);
    await tick();
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("pauses polling while the document is hidden and resumes when visible again", async () => {
    replyWith("pending");
    replyWith("done");

    let hidden = true;
    const descriptor = Object.getOwnPropertyDescriptor(document, "hidden");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });

    try {
      render(<AssessmentPoller recordingId="rec-1" status="pending" />);
      await tick();
      await tick();
      expect(fetch).not.toHaveBeenCalled();

      hidden = false;
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await tick();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(refresh).not.toHaveBeenCalled();

      await tick();
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      if (descriptor) Object.defineProperty(document, "hidden", descriptor);
      else Reflect.deleteProperty(document, "hidden");
    }
  });
});
