// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Mode } from "@/lib/practice";
import { resetNextMocks, router } from "@/test/next";

vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import { VIRTUAL_INTERVIEWER_KEY } from "../preferences";

import { RecordSession } from "./record-session";
import { INTERVIEWER_BACKGROUNDS, pickRandomBackgroundIndex } from "./virtual-interviewer-stage";

const push = router.push;

const topic = { id: "6f1c2a4e-8b1d-4c3a-9e2f-1a2b3c4d5e6f", text: "Describe your best day." };

// ---- Fakes for the browser APIs the component depends on ------------------------------------

const track = {
  stop: vi.fn(() => {
    // Real browsers end active MediaRecorders (firing ondataavailable/onstop) when their tracks stop.
    for (const recorder of FakeMediaRecorder.instances) {
      if (recorder.state === "recording") recorder.stop();
    }
  }),
};
const fakeStream = (id = "stream") => ({ id, getTracks: () => [track] });
const getUserMedia = vi.fn();

class FakeMediaRecorder {
  static supported = new Set<string>();
  static isTypeSupported = (type: string) => FakeMediaRecorder.supported.has(type);
  static instances: FakeMediaRecorder[] = [];

  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  start = vi.fn<(timeslice?: number) => void>(() => {
    this.state = "recording";
  });
  stop = vi.fn(() => {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["chunk"], { type: this.mimeType }) });
    this.onstop?.();
  });

  emitError() {
    this.state = "inactive";
    this.onerror?.(new Event("error"));
  }

  constructor(
    public stream: unknown,
    public options?: { mimeType?: string },
  ) {
    this.mimeType = options?.mimeType ?? "";
    FakeMediaRecorder.instances.push(this);
  }
}

/** The byte every analyser sample reads as: 128 is silence, 0 and 255 are full scale. */
let micSample = 128;

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  close = vi.fn(() => Promise.resolve());
  sources: unknown[] = [];

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createMediaStreamSource(stream: unknown) {
    this.sources.push(stream);
    return { connect: vi.fn(), disconnect: vi.fn() };
  }

  createAnalyser() {
    return {
      fftSize: 2048,
      getByteTimeDomainData: (data: Uint8Array) => data.fill(micSample),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  }
}

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let uploadHandler: FetchHandler;
const toUrl = (input: RequestInfo | URL) => (input instanceof Request ? input.url : input.toString());
const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
  const url = toUrl(input);
  if (url.startsWith("/api/recordings")) return Promise.resolve(uploadHandler(url, init));
  throw new Error(`Unexpected fetch ${url}`);
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const uploadCalls = () => fetchMock.mock.calls.filter(([url]) => toUrl(url).startsWith("/api/recordings"));
const uploadQuery = (index = 0) => Object.fromEntries(new URL(toUrl(uploadCalls()[index][0]), "http://x").searchParams);

beforeEach(async () => {
  await resetNextMocks();
  localStorage.clear();
  track.stop.mockClear();
  getUserMedia.mockReset().mockImplementation(() => Promise.resolve(fakeStream()));
  FakeMediaRecorder.instances = [];
  FakeAudioContext.instances = [];
  micSample = 128;
  FakeMediaRecorder.supported = new Set(["video/webm;codecs=vp9,opus", "video/webm", "audio/webm;codecs=opus"]);
  uploadHandler = () => json({ id: "rec-9" }, 201);
  fetchMock.mockClear();

  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "mediaDevices");
  Reflect.deleteProperty(window, "matchMedia");
});

/** Switches to fake setInterval/Date so timers can be advanced; everything else stays real. */
function useFakeClock() {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  return (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
}

const startButton = () => screen.getByRole("button", { name: "Start recording" });
const stopButton = () => screen.getByRole("button", { name: "Stop and save" });

async function renderReady({ mode = "video", speakSeconds = 60 }: { mode?: Mode; speakSeconds?: number | null } = {}) {
  const user = userEvent.setup();
  render(<RecordSession topic={topic} speakSeconds={speakSeconds} mode={mode} />);
  await waitFor(() => expect(startButton()).toBeEnabled());
  return user;
}

describe("a video recording", () => {
  it("asks for the camera and microphone, records straight away, then uploads and opens it", async () => {
    const user = await renderReady({ mode: "video" });
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: true });
    expect(screen.getByText(topic.text, { selector: "p" })).toBeInTheDocument();

    await user.click(startButton());

    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(FakeMediaRecorder.instances[0].start).toHaveBeenCalledWith(1000);
    expect(FakeMediaRecorder.instances[0].options?.mimeType).toBe("video/webm;codecs=vp9,opus");

    await user.click(stopButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    expect(uploadQuery()).toEqual({ topicId: topic.id, durationSeconds: "0" });
    const [, init] = uploadCalls()[0];
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("video/webm;codecs=vp9,opus");
    expect(init?.body).toBeInstanceOf(Blob);
  });
});

describe("an audio-only recording", () => {
  it("asks only for the microphone, shows no video, and records audio", async () => {
    const user = await renderReady({ mode: "audio" });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(document.querySelector("video")).toBeNull();

    await user.click(startButton());
    expect(FakeMediaRecorder.instances[0].options?.mimeType).toBe("audio/webm;codecs=opus");
    await user.click(stopButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    const [, init] = uploadCalls()[0];
    expect(new Headers(init?.headers).get("Content-Type")).toBe("audio/webm;codecs=opus");
  });

  it("falls back to MP4 audio where WebM isn't supported, as in Safari", async () => {
    FakeMediaRecorder.supported = new Set(["video/mp4", "audio/mp4"]);
    const user = await renderReady({ mode: "audio" });
    await user.click(startButton());
    expect(FakeMediaRecorder.instances[0].options?.mimeType).toBe("audio/mp4");
  });
});

describe("the microphone level meter", () => {
  const meter = () => screen.getByRole("meter", { name: "Microphone level" });

  it("moves with the microphone input in audio-only mode", async () => {
    const advance = useFakeClock();
    await renderReady({ mode: "audio" });
    // The meter opens its audio context in an effect, which can run after the Start button is enabled.
    // vi.waitFor polls on real timers, which the fake clock leaves alone.
    await vi.waitFor(() => expect(FakeAudioContext.instances[0]?.sources).toHaveLength(1));

    await advance(200);
    expect(Number(meter().getAttribute("aria-valuenow"))).toBe(0);

    micSample = 255;
    await advance(200);
    expect(Number(meter().getAttribute("aria-valuenow"))).toBeGreaterThan(50);
  });

  it("isn't shown for video, which has the camera preview instead", async () => {
    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={false} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
    expect(FakeAudioContext.instances).toHaveLength(0);
    unmount();

    await renderReady({ mode: "video" });
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
  });

  it("resumes a suspended AudioContext and catches close() rejections on cleanup", async () => {
    const resume = vi.fn(() => Promise.resolve());
    const close = vi.fn(() => Promise.reject(new DOMException("Already closed", "InvalidStateError")));

    class SuspendedAudioContext extends FakeAudioContext {
      state = "suspended";
      resume = resume;
      close = close;
    }

    vi.stubGlobal("AudioContext", SuspendedAudioContext);
    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="audio" />);
    await waitFor(() => expect(resume).toHaveBeenCalledTimes(1));

    unmount();
    expect(close).toHaveBeenCalledTimes(1);
    // Flush microtasks so an unhandled rejection would surface here.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

describe("the speaking timer", () => {
  const timer = () => screen.getByRole("timer");

  it("shows the speaking time before recording starts", async () => {
    await renderReady({ speakSeconds: 90 });
    expect(screen.getByText("Speaking time: 1:30")).toBeInTheDocument();
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });

  it("counts down while recording", async () => {
    const advance = useFakeClock();
    const user = await renderReady({ speakSeconds: 10 });
    await user.click(startButton());
    expect(timer()).toHaveTextContent("0:10");

    await advance(4000);

    expect(timer()).toHaveTextContent("0:06");
  });

  it("flashes at zero and keeps recording instead of cutting the speaker off", async () => {
    const advance = useFakeClock();
    const user = await renderReady({ speakSeconds: 10 });
    await user.click(startButton());

    await advance(10_000);

    expect(timer()).toHaveTextContent("0:00");
    expect(timer()).toHaveClass("flash");
    expect(screen.getByText(/Time's up/)).toBeInTheDocument();
    expect(FakeMediaRecorder.instances[0].stop).not.toHaveBeenCalled();
    expect(stopButton()).toBeInTheDocument();
    expect(uploadCalls()).toHaveLength(0);
  });

  it("then shows how far over time the speaker is, without flashing", async () => {
    const advance = useFakeClock();
    const user = await renderReady({ speakSeconds: 10 });
    await user.click(startButton());

    await advance(33_000);

    expect(timer()).toHaveTextContent("+0:23");
    expect(timer()).not.toHaveClass("flash");
    expect(timer()).toHaveClass("overtime");
    expect(FakeMediaRecorder.instances[0].stop).not.toHaveBeenCalled();
  });

  it("says there's no time limit before recording starts, when there isn't one", async () => {
    await renderReady({ speakSeconds: null });
    expect(screen.getByText("No time limit")).toBeInTheDocument();
  });

  it("counts up with no time limit, never flashing or showing overtime", async () => {
    const advance = useFakeClock();
    const user = await renderReady({ speakSeconds: null });
    await user.click(startButton());
    expect(timer()).toHaveTextContent("0:00");

    await advance(754_000);

    expect(timer()).toHaveTextContent("12:34");
    expect(timer()).not.toHaveClass("flash");
    expect(timer()).not.toHaveClass("overtime");
    expect(screen.queryByText(/Time's up/)).not.toBeInTheDocument();
  });

  it("saves the full duration, overtime included, when the speaker stops", async () => {
    const advance = useFakeClock();
    const user = await renderReady({ speakSeconds: 10 });
    await user.click(startButton());
    await advance(33_000);

    await user.click(stopButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    expect(uploadQuery().durationSeconds).toBe("33");
  });

  it("lets the speaker stop early, and saves the elapsed time", async () => {
    const advance = useFakeClock();
    const user = await renderReady({ speakSeconds: 60 });
    await user.click(startButton());
    await advance(7000);

    await user.click(stopButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    expect(uploadQuery().durationSeconds).toBe("7");
  });
});

describe("device access", () => {
  it("waits for access before recording can start", async () => {
    let grant!: (stream: unknown) => void;
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);

    expect(screen.getByText(/Waiting for camera and microphone access/)).toBeInTheDocument();
    expect(startButton()).toBeDisabled();

    grant(fakeStream());
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.queryByText(/Waiting for/)).not.toBeInTheDocument();
  });

  it("only mentions the microphone in audio-only mode", async () => {
    getUserMedia.mockReturnValue(new Promise(() => {}));
    render(<RecordSession topic={topic} speakSeconds={60} mode="audio" />);
    expect(screen.getByText("Waiting for microphone access…")).toBeInTheDocument();
  });

  it.each([
    ["video", /needs camera and microphone access/],
    ["audio", /needs microphone access/],
  ] as const)("explains when %s access is denied and lets the user try again", async (mode, message) => {
    getUserMedia.mockRejectedValueOnce(new Error("NotAllowedError"));
    const user = userEvent.setup();
    render(<RecordSession topic={topic} speakSeconds={60} mode={mode} />);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("reports unavailable when the browser has no media API", async () => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    expect(await screen.findByText(/needs camera and microphone access/)).toBeInTheDocument();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("reports unavailable when MediaRecorder is missing", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    render(<RecordSession topic={topic} speakSeconds={60} mode="audio" />);
    expect(await screen.findByText(/needs microphone access/)).toBeInTheDocument();
  });
});

describe("changing the setup", () => {
  it("links back to the setup page with the topic, speaking time and mode filled in", async () => {
    await renderReady({ mode: "audio", speakSeconds: 300 });
    expect(screen.getByRole("link", { name: "Change setup" })).toHaveAttribute(
      "href",
      `/practice?topic=${topic.id}&speak=300&mode=audio`,
    );
  });

  it("is offered even when access is denied", async () => {
    getUserMedia.mockRejectedValueOnce(new Error("NotAllowedError"));
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    await screen.findByText(/needs camera and microphone access/);
    expect(screen.getByRole("link", { name: "Change setup" })).toBeInTheDocument();
  });

  it("isn't offered while recording, so a take can't be abandoned by accident", async () => {
    const user = await renderReady();
    await user.click(startButton());
    expect(screen.queryByRole("link", { name: "Change setup" })).not.toBeInTheDocument();
  });
});

describe("saving", () => {
  async function recordAndStop() {
    const user = await renderReady();
    await user.click(startButton());
    await user.click(stopButton());
    return user;
  }

  it("shows a saving message while uploading", async () => {
    let finish!: (res: Response) => void;
    uploadHandler = () => new Promise<Response>((resolve) => (finish = resolve));
    await recordAndStop();

    expect(await screen.findByText("Saving your recording…")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();

    finish(json({ id: "rec-9" }, 201));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
  });

  it("reports an upload failure and retries the same recording", async () => {
    uploadHandler = () => json({ error: "The upload was empty." }, 400);
    const user = await recordAndStop();

    expect(await screen.findByText("Couldn't save your recording. The upload was empty.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    const firstBody = uploadCalls()[0][1]?.body;

    uploadHandler = () => json({ id: "rec-10" }, 201);
    await user.click(screen.getByRole("button", { name: "Try saving again" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-10"));
    expect(uploadCalls()).toHaveLength(2);
    expect(uploadCalls()[1][1]?.body).toBe(firstBody);
    expect(FakeMediaRecorder.instances).toHaveLength(1);
  });

  it("reports a network failure while uploading", async () => {
    uploadHandler = () => {
      throw new Error("Network down");
    };
    await recordAndStop();
    expect(await screen.findByText("Couldn't save your recording. Network down")).toBeInTheDocument();
  });

  it("falls back to a generic message when the error response isn't JSON", async () => {
    uploadHandler = () => new Response("Bad gateway", { status: 502 });
    await recordAndStop();
    expect(await screen.findByText("Couldn't save your recording. The upload failed.")).toBeInTheDocument();
  });

  it("falls back to the browser default MIME type when none are supported", async () => {
    FakeMediaRecorder.supported = new Set();
    const user = await renderReady();
    await user.click(startButton());
    expect(FakeMediaRecorder.instances[0].options?.mimeType).toBeUndefined();
  });

  it("recovers from a MediaRecorder error without uploading and lets the speaker start again", async () => {
    const user = await renderReady();
    await user.click(startButton());
    expect(stopButton()).toBeInTheDocument();

    act(() => FakeMediaRecorder.instances[0].emitError());

    expect(screen.getByText(/Recording stopped unexpectedly/i)).toBeInTheDocument();
    expect(startButton()).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Stop and save" })).not.toBeInTheDocument();
    expect(uploadCalls()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();

    await user.click(startButton());
    expect(screen.queryByText(/Recording stopped unexpectedly/i)).not.toBeInTheDocument();
    await user.click(stopButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
  });
});

describe("cleanup", () => {
  it("stops the tracks and closes the audio context on unmount", async () => {
    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="audio" />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    unmount();

    expect(track.stop).toHaveBeenCalled();
    expect(FakeAudioContext.instances[0].close).toHaveBeenCalled();
  });

  it("stops a stream that arrives after unmount", async () => {
    let grant!: (stream: unknown) => void;
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);

    unmount();
    grant(fakeStream());

    await waitFor(() => expect(track.stop).toHaveBeenCalled());
  });

  it("attaches a fresh stream when the page is hidden and shown again", async () => {
    const streams = [fakeStream("first"), fakeStream("second")];
    getUserMedia.mockImplementation(() => Promise.resolve(streams.shift()));

    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <RecordSession topic={topic} speakSeconds={60} mode="video" />
      </Activity>
    );
    const { container, rerender } = render(page("visible"));
    await waitFor(() => expect(startButton()).toBeEnabled());
    const video = container.querySelector("video")!;
    // The stream is attached in an effect, which can run after the Start button is enabled.
    await waitFor(() => expect((video.srcObject as unknown as { id: string } | null)?.id).toBe("first"));

    // Next.js hides the page when navigating away, then shows it again on return.
    rerender(page("hidden"));
    rerender(page("visible"));

    await waitFor(() => expect((video.srcObject as unknown as { id: string } | null)?.id).toBe("second"));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("closes the audio context when hidden and opens a new one when shown again", async () => {
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <RecordSession topic={topic} speakSeconds={60} mode="audio" />
      </Activity>
    );
    const { rerender } = render(page("visible"));
    await waitFor(() => expect(FakeAudioContext.instances).toHaveLength(1));

    rerender(page("hidden"));
    expect(FakeAudioContext.instances[0].close).toHaveBeenCalled();
    rerender(page("visible"));

    await waitFor(() => expect(FakeAudioContext.instances).toHaveLength(2));
  });

  it("cancels capture on unmount while recording without uploading, redirecting, or leaking srcObject", async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    const video = container.querySelector("video")!;
    await waitFor(() => expect(video.srcObject).not.toBeNull());

    await user.click(startButton());
    expect(FakeMediaRecorder.instances[0].state).toBe("recording");

    unmount();

    expect(track.stop).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(uploadCalls()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("cancels capture when hidden via Activity while recording and resets to ready on return", async () => {
    const streams = [fakeStream("first"), fakeStream("second")];
    getUserMedia.mockImplementation(() => Promise.resolve(streams.shift()));
    const user = userEvent.setup();

    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <RecordSession topic={topic} speakSeconds={60} mode="video" />
      </Activity>
    );
    const { container, rerender } = render(page("visible"));
    await waitFor(() => expect(startButton()).toBeEnabled());
    const video = container.querySelector("video")!;
    await waitFor(() => expect((video.srcObject as unknown as { id: string } | null)?.id).toBe("first"));

    await user.click(startButton());
    expect(stopButton()).toBeInTheDocument();

    rerender(page("hidden"));

    expect(track.stop).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(uploadCalls()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();

    rerender(page("visible"));

    await waitFor(() => expect(startButton()).toBeEnabled());
    await waitFor(() => expect((video.srcObject as unknown as { id: string } | null)?.id).toBe("second"));
    expect(screen.queryByRole("button", { name: "Stop and save" })).not.toBeInTheDocument();
  });

  it("aborts an in-flight upload on unmount and never redirects if it resolves late", async () => {
    let finish!: (res: Response) => void;
    let capturedSignal: AbortSignal | null | undefined;
    uploadHandler = (_url, init) => {
      capturedSignal = init?.signal;
      return new Promise<Response>((resolve) => (finish = resolve));
    };

    const user = userEvent.setup();
    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    await user.click(startButton());
    await user.click(stopButton());

    await screen.findByText("Saving your recording…");
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    unmount();

    expect(capturedSignal?.aborted).toBe(true);

    // Even if the response resolves concurrently with abort, it must not redirect.
    finish(json({ id: "rec-late" }, 201));
    await Promise.resolve();
    await Promise.resolve();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("recording with an attached story", () => {
  const story = {
    id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    title: "Zero-downtime billing migration",
    situation: "Legacy monolith dropped 2% of renewal jobs.",
    task: "Move billing without pausing charges.",
    action: "Built shadow ledger with automated parity checks.",
    result: "Zero missed invoices and 95% fewer pages.",
  };

  it("renders no cue card panel when no story is attached", async () => {
    await renderReady();
    expect(screen.queryByRole("region", { name: "Story cue card" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /notes/i })).not.toBeInTheDocument();
  });

  it("shows the attached story title, S/T/A/R cue card, preserves storyId in Change setup, and sends storyId on upload", async () => {
    const user = userEvent.setup();
    render(<RecordSession topic={topic} speakSeconds={120} mode="video" story={story} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    const cueCard = screen.getByRole("region", { name: "Story cue card" });
    expect(cueCard).toHaveTextContent("Zero-downtime billing migration");
    expect(cueCard).toHaveTextContent("Legacy monolith dropped 2% of renewal jobs.");
    expect(cueCard).toHaveTextContent("Move billing without pausing charges.");
    expect(cueCard).toHaveTextContent("Built shadow ledger with automated parity checks.");
    expect(cueCard).toHaveTextContent("Zero missed invoices and 95% fewer pages.");

    expect(screen.getByRole("link", { name: "Change setup" })).toHaveAttribute(
      "href",
      `/practice?topic=${topic.id}&speak=120&mode=video&story=${story.id}`,
    );

    await user.click(startButton());
    await user.click(stopButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    expect(uploadQuery()).toEqual({ topicId: topic.id, durationSeconds: "0", storyId: story.id });
  });

  it("toggles Show / Hide notes during prep and while recording without interrupting media capture", async () => {
    const advance = useFakeClock();
    const user = userEvent.setup();
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" story={story} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    // Starts visible during prep; hiding collapses the S/T/A/R bullets.
    const hideBtn = screen.getByRole("button", { name: "Hide notes" });
    expect(hideBtn).toHaveAttribute("aria-expanded", "true");
    await user.click(hideBtn);

    const showBtn = screen.getByRole("button", { name: "Show notes" });
    expect(showBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/Legacy monolith dropped 2%/)).not.toBeInTheDocument();

    // Start recording with notes hidden, then show and hide them mid-recording.
    await user.click(startButton());
    const recorder = FakeMediaRecorder.instances[0];
    expect(recorder.state).toBe("recording");
    await advance(5000);
    expect(screen.getByRole("timer")).toHaveTextContent("0:55");

    await user.click(screen.getByRole("button", { name: "Show notes" }));
    expect(screen.getByText(/Legacy monolith dropped 2%/)).toBeInTheDocument();
    expect(recorder.state).toBe("recording");
    expect(recorder.stop).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await advance(5000);
    expect(screen.getByRole("timer")).toHaveTextContent("0:50");

    await user.click(screen.getByRole("button", { name: "Hide notes" }));
    expect(screen.queryByText(/Legacy monolith dropped 2%/)).not.toBeInTheDocument();
    expect(recorder.state).toBe("recording");
    expect(recorder.stop).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await user.click(stopButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    expect(uploadQuery()).toEqual({ topicId: topic.id, durationSeconds: "10", storyId: story.id });
  });

  it("omits empty S/T/A/R sections and shows a fallback when no notes are saved yet", async () => {
    const partial = {
      id: story.id,
      title: "Caching redesign",
      situation: "Checkout p99 spiked.",
      task: "   ",
      action: "",
      result: "Dropped p99 by 62%.",
    };
    const { rerender } = render(<RecordSession topic={topic} speakSeconds={120} mode="video" story={partial} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    const cueCard = screen.getByRole("region", { name: "Story cue card" });
    expect(cueCard).toHaveTextContent("Situation");
    expect(cueCard).toHaveTextContent("Result");
    expect(cueCard).not.toHaveTextContent("Task");
    expect(cueCard).not.toHaveTextContent("Action");

    const empty = { id: story.id, title: "Draft story", situation: "", task: "", action: "", result: "" };
    rerender(<RecordSession topic={topic} speakSeconds={120} mode="video" story={empty} />);
    expect(screen.getByText(/No S\/T\/A\/R notes saved/i)).toBeInTheDocument();
  });
});

describe("attached Target Role", () => {
  const role = { id: "2d4f6a8c-1b3e-4f5a-8c7d-9e0f1a2b3c4d", title: "Staff Engineer", company: "Acme" };

  it("displays the Target Role, carries it in Change setup, and sends targetRoleId on upload", async () => {
    const user = userEvent.setup();
    render(<RecordSession topic={topic} speakSeconds={120} mode="video" targetRole={role} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    expect(screen.getByText("Staff Engineer · Acme")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change setup" })).toHaveAttribute(
      "href",
      `/practice?topic=${topic.id}&speak=120&mode=video&role=${role.id}`,
    );

    await user.click(startButton());
    await user.click(screen.getByRole("button", { name: "Stop and save" }));

    await waitFor(() => expect(uploadCalls()).toHaveLength(1));
    const url = new URL(toUrl(uploadCalls()[0][0]), "http://localhost");
    expect(url.searchParams.get("targetRoleId")).toBe(role.id);
  });
});

describe("Virtual Interviewer", () => {
  async function speakAndPause(advance: (ms: number) => Promise<void>) {
    micSample = 220;
    await advance(800);
    micSample = 128;
    await advance(500);
  }

  it("defaults to on, reads and writes localStorage, honours the initial prop, and forwards state in Change setup", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    const toggle = screen.getByRole("button", { name: "Virtual Interviewer" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Interviewer")).toBeInTheDocument();

    // Turning it off hides the stage, persists to localStorage, and forwards in Change setup.
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Interviewer")).not.toBeInTheDocument();
    expect(localStorage.getItem(VIRTUAL_INTERVIEWER_KEY)).toBe("0");
    expect(screen.getByRole("link", { name: "Change setup" })).toHaveAttribute(
      "href",
      `/practice?topic=${topic.id}&speak=60&mode=video&interviewer=0`,
    );
    unmount();

    // A new session with no explicit prop reads the stored preference.
    const second = render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.getByRole("button", { name: "Virtual Interviewer" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Interviewer")).not.toBeInTheDocument();
    second.unmount();

    // An explicit initial prop wins over localStorage in both directions.
    const third = render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.getByRole("button", { name: "Virtual Interviewer" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Interviewer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change setup" })).toHaveAttribute(
      "href",
      `/practice?topic=${topic.id}&speak=60&mode=video&interviewer=1`,
    );
    third.unmount();

    localStorage.setItem(VIRTUAL_INTERVIEWER_KEY, "1");
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={false} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.getByRole("button", { name: "Virtual Interviewer" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Interviewer")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change setup" })).toHaveAttribute(
      "href",
      `/practice?topic=${topic.id}&speak=60&mode=video&interviewer=0`,
    );
  });

  it("shows 'Interviewer' by default or when company is blank, and 'Interviewer · <Company>' when a company is attached", async () => {
    const { rerender } = render(
      <RecordSession
        topic={topic}
        speakSeconds={60}
        mode="video"
        interviewer={true}
        targetRole={{ id: "2d4f6a8c-1b3e-4f5a-8c7d-9e0f1a2b3c4d", title: "Staff Engineer", company: "   " }}
      />,
    );
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.getByText("Interviewer")).toBeInTheDocument();

    rerender(
      <RecordSession
        topic={topic}
        speakSeconds={60}
        mode="video"
        interviewer={true}
        targetRole={{ id: "2d4f6a8c-1b3e-4f5a-8c7d-9e0f1a2b3c4d", title: "Staff Engineer", company: "  Acme  " }}
      />,
    );
    expect(screen.getByText("Interviewer · Acme")).toBeInTheDocument();
  });

  it("keeps the same <video> mounted across toggles and mid-recording, and hides/shows self-view without disrupting capture", async () => {
    const user = userEvent.setup();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    const video = container.querySelector("video")!;
    await waitFor(() => expect(video.srcObject).not.toBeNull());
    const initialStream = video.srcObject;

    // Disable and re-enable Virtual Interviewer before recording: same <video> node, stream intact, self-view visible.
    await user.click(screen.getByRole("button", { name: "Virtual Interviewer" }));
    expect(container.querySelector("video")).toBe(video);
    expect(video.srcObject).toBe(initialStream);
    expect(video).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Virtual Interviewer" }));
    expect(container.querySelector("video")).toBe(video);
    expect(video.srcObject).toBe(initialStream);
    expect(video).toBeVisible();

    // Hide and show self-view while in ready phase.
    const hideSelfView = screen.getByRole("button", { name: "Hide self-view" });
    expect(hideSelfView).not.toHaveAttribute("aria-pressed");
    await user.click(hideSelfView);
    expect(video).not.toBeVisible();
    expect(video.srcObject).toBe(initialStream);

    const showSelfView = screen.getByRole("button", { name: "Show self-view" });
    expect(showSelfView).not.toHaveAttribute("aria-pressed");
    await user.click(showSelfView);
    expect(video).toBeVisible();

    // Start recording, toggle Virtual Interviewer off and back on, and hide self-view mid-recording.
    await user.click(startButton());
    const recorder = FakeMediaRecorder.instances[0];
    expect(recorder.state).toBe("recording");

    await user.click(screen.getByRole("button", { name: "Virtual Interviewer" }));
    expect(container.querySelector("video")).toBe(video);
    expect(video.srcObject).toBe(initialStream);
    expect(recorder.state).toBe("recording");
    expect(recorder.stop).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Virtual Interviewer" }));
    expect(container.querySelector("video")).toBe(video);
    expect(video.srcObject).toBe(initialStream);
    expect(recorder.state).toBe("recording");

    await user.click(screen.getByRole("button", { name: "Hide self-view" }));
    expect(video).not.toBeVisible();
    expect(recorder.state).toBe("recording");
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await user.click(stopButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
    expect(uploadCalls()).toHaveLength(1);
  });

  it("renders the Virtual Interviewer stage and compact microphone meter by default in audio-only mode", async () => {
    const advance = useFakeClock();
    render(<RecordSession topic={topic} speakSeconds={60} mode="audio" />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    expect(document.querySelector("video")).toBeNull();
    expect(screen.getByText("Interviewer")).toBeInTheDocument();
    expect(screen.queryByText(/Microphone ready\./)).not.toBeInTheDocument();

    const meter = screen.getByRole("meter", { name: "Microphone level" });
    await vi.waitFor(() => expect(FakeAudioContext.instances[0]?.sources).toHaveLength(1));

    await advance(200);
    expect(Number(meter.getAttribute("aria-valuenow"))).toBe(0);

    micSample = 255;
    await advance(200);
    expect(Number(meter.getAttribute("aria-valuenow"))).toBeGreaterThan(50);
  });

  it("cycles through distinct interviewers with Switch interviewer in ready and hides it once recording starts", async () => {
    const user = userEvent.setup();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    const switchButton = screen.getByRole("button", { name: "Switch interviewer" });
    const bubbleSvg = () => container.querySelector("svg.bubble")!;
    const bubbleFill = () => bubbleSvg().querySelector("path")?.style.fill ?? "";

    // Decorative illustration is hidden from assistive tech and looks straight ahead (pupils centred at 46 & 74).
    expect(bubbleSvg()).toHaveAttribute("aria-hidden", "true");
    const pupils = Array.from(bubbleSvg().querySelectorAll('circle[r="4"]')).map((c) => c.getAttribute("cx"));
    expect(pupils).toEqual(["46", "74"]);

    const seenFills = new Set([bubbleFill()]);
    await user.click(switchButton);
    seenFills.add(bubbleFill());
    await user.click(switchButton);
    seenFills.add(bubbleFill());
    await user.click(switchButton);
    seenFills.add(bubbleFill());
    expect(seenFills.size).toBeGreaterThanOrEqual(3);

    // Once recording starts, Switch interviewer is hidden while Virtual Interviewer toggle stays available.
    await user.click(startButton());
    expect(screen.queryByRole("button", { name: "Switch interviewer" })).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Virtual Interviewer" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Interviewer")).not.toBeInTheDocument();
  });

  it("renders a decorative room backdrop, randomises to a different room on Switch interviewer, and preserves it across toggles", async () => {
    const user = userEvent.setup();
    const validSrcs = new Set(INTERVIEWER_BACKGROUNDS.map((bg) => bg.src));
    const { container, unmount } = render(
      <RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />,
    );
    await waitFor(() => expect(startButton()).toBeEnabled());

    const bgImg = () => container.querySelector<HTMLImageElement>("img.interviewer-background");
    const bubbleFill = () => container.querySelector("svg.bubble path")?.getAttribute("style") ?? "";

    const initialBg = bgImg();
    expect(initialBg).not.toBeNull();
    expect(initialBg).toHaveAttribute("alt", "");
    expect(initialBg).toHaveAttribute("aria-hidden", "true");
    expect(validSrcs.has(initialBg!.getAttribute("src") ?? "")).toBe(true);

    // Clicking Switch interviewer always changes to a different room (never repeating the current one).
    const switchButton = screen.getByRole("button", { name: "Switch interviewer" });
    let previousSrc = initialBg!.getAttribute("src");
    for (let i = 0; i < 6; i++) {
      await user.click(switchButton);
      const nextSrc = bgImg()!.getAttribute("src");
      expect(validSrcs.has(nextSrc ?? "")).toBe(true);
      expect(nextSrc).not.toBe(previousSrc);
      previousSrc = nextSrc;
    }

    // Toggling Virtual Interviewer off hides the backdrop; toggling back on keeps the same persona and room.
    const fillBeforeToggle = bubbleFill();
    const toggle = screen.getByRole("button", { name: "Virtual Interviewer" });
    await user.click(toggle);
    expect(bgImg()).toBeNull();

    await user.click(toggle);
    expect(bgImg()!.getAttribute("src")).toBe(previousSrc);
    expect(bubbleFill()).toBe(fillBeforeToggle);
    unmount();

    // Audio-only mode also renders the decorative room backdrop when Virtual Interviewer is enabled.
    const audioView = render(<RecordSession topic={topic} speakSeconds={60} mode="audio" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    const audioBg = audioView.container.querySelector<HTMLImageElement>("img.interviewer-background");
    expect(audioBg).not.toBeNull();
    expect(validSrcs.has(audioBg!.getAttribute("src") ?? "")).toBe(true);
  });

  it("pickRandomBackgroundIndex never repeats excludeIndex and reaches every other room", () => {
    const count = INTERVIEWER_BACKGROUNDS.length;
    expect(count).toBe(5);

    for (let exclude = 0; exclude < count; exclude++) {
      const seen = new Set<number>();
      for (let step = 0; step < count - 1; step++) {
        vi.spyOn(Math, "random").mockReturnValueOnce((step + 0.5) / (count - 1));
        const picked = pickRandomBackgroundIndex(exclude);
        expect(picked).not.toBe(exclude);
        expect(picked).toBeGreaterThanOrEqual(0);
        expect(picked).toBeLessThan(count);
        seen.add(picked);
      }
      expect(seen.size).toBe(count - 1);
    }

    // Without an excludeIndex, all rooms are reachable.
    vi.spyOn(Math, "random").mockReturnValueOnce(0);
    expect(pickRandomBackgroundIndex()).toBe(0);
    vi.spyOn(Math, "random").mockReturnValueOnce(0.999);
    expect(pickRandomBackgroundIndex()).toBe(count - 1);
  });

  it("does not render the Virtual Interviewer stage while devices are pending or unavailable", async () => {
    let grant!: (stream: unknown) => void;
    getUserMedia.mockReturnValueOnce(new Promise((resolve) => (grant = resolve)));

    const { unmount } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />);
    expect(screen.getByText(/Waiting for camera and microphone access/)).toBeInTheDocument();
    expect(screen.queryByText("Interviewer")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Virtual Interviewer" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch interviewer" })).not.toBeInTheDocument();

    grant(fakeStream());
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.getByText("Interviewer")).toBeInTheDocument();
    unmount();

    getUserMedia.mockRejectedValueOnce(new Error("NotAllowedError"));
    render(<RecordSession topic={topic} speakSeconds={60} mode="audio" interviewer={true} />);
    expect(await screen.findByText(/needs microphone access/)).toBeInTheDocument();
    expect(screen.queryByText("Interviewer")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Virtual Interviewer" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shares one AudioContext and nods sparingly after speech and a natural pause during recording", async () => {
    const advance = useFakeClock();
    const user = userEvent.setup();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="audio" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    await vi.waitFor(() => expect(FakeAudioContext.instances).toHaveLength(1));

    const figure = () => container.querySelector(".interviewer-figure")!;

    // Before recording starts, speech + pause does not trigger a nod.
    await speakAndPause(advance);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    // During recording, speech followed by a brief pause triggers a nod.
    await user.click(startButton());
    micSample = 220;
    await advance(800);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    micSample = 128;
    await advance(500);
    expect(figure()).toHaveAttribute("data-nodding", "true");

    // The nod finishes cleanly.
    await advance(1000);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    // Another speech + pause immediately within the cooldown does not bob erratically.
    await speakAndPause(advance);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    // Still only a single AudioContext shared between the level meter and the interviewer.
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("does not fire a delayed phantom nod when silence continues past cooldown after a cooldown speech+pause", async () => {
    const advance = useFakeClock();
    const user = userEvent.setup();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="audio" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    await vi.waitFor(() => expect(FakeAudioContext.instances).toHaveLength(1));

    const figure = () => container.querySelector(".interviewer-figure")!;

    await user.click(startButton());
    await speakAndPause(advance);
    expect(figure()).toHaveAttribute("data-nodding", "true");

    // Let the first nod finish, then speak and pause again while still inside the 6s cooldown.
    await advance(1000);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    await speakAndPause(advance);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    // Stay silent well past cooldown; no delayed phantom nod should fire.
    for (let elapsed = 0; elapsed < 7000; elapsed += 200) {
      await advance(200);
      expect(figure()).not.toHaveAttribute("data-nodding", "true");
    }

    // Fresh speech + pause after cooldown still nods normally.
    await speakAndPause(advance);
    expect(figure()).toHaveAttribute("data-nodding", "true");
  });

  it("observes live speech energy for nods in video mode when Virtual Interviewer is enabled", async () => {
    const advance = useFakeClock();
    const user = userEvent.setup();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    await vi.waitFor(() => expect(FakeAudioContext.instances).toHaveLength(1));

    await user.click(startButton());
    await speakAndPause(advance);

    expect(container.querySelector(".interviewer-figure")).toHaveAttribute("data-nodding", "true");
  });

  it("blinks periodically while the Virtual Interviewer stage is active", async () => {
    const advance = useFakeClock();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    const figure = () => container.querySelector(".interviewer-figure")!;
    const bubble = () => container.querySelector("svg.bubble")!;

    expect(figure()).not.toHaveAttribute("data-blinking", "true");
    expect(bubble().querySelectorAll('circle[r="4"]')).toHaveLength(2);

    let blinked = false;
    for (let elapsed = 0; elapsed < 6000; elapsed += 100) {
      await advance(100);
      if (figure().getAttribute("data-blinking") === "true") {
        blinked = true;
        break;
      }
    }
    expect(blinked).toBe(true);
    expect(bubble()).toHaveAttribute("aria-hidden", "true");
    expect(bubble().querySelectorAll('circle[r="4"]')).toHaveLength(0);

    // Eyes re-open shortly after the blink.
    await advance(300);
    expect(figure()).not.toHaveAttribute("data-blinking", "true");
    expect(bubble().querySelectorAll('circle[r="4"]')).toHaveLength(2);
  });

  it("suppresses blink and nod cues when prefers-reduced-motion: reduce is active and reacts to live changes", async () => {
    const listeners = new Set<() => void>();
    const mediaQuery = {
      matches: true,
      media: "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn((_event: string, listener: () => void) => listeners.add(listener)),
      removeEventListener: vi.fn((_event: string, listener: () => void) => listeners.delete(listener)),
    };
    Object.defineProperty(window, "matchMedia", {
      value: vi.fn(() => mediaQuery),
      configurable: true,
    });

    const advance = useFakeClock();
    const user = userEvent.setup();
    const { container } = render(<RecordSession topic={topic} speakSeconds={60} mode="audio" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    await vi.waitFor(() => expect(FakeAudioContext.instances).toHaveLength(1));

    const figure = () => container.querySelector(".interviewer-figure")!;

    // No blinking while reduced motion is enabled.
    for (let elapsed = 0; elapsed < 6000; elapsed += 100) {
      await advance(100);
      expect(figure()).not.toHaveAttribute("data-blinking", "true");
    }

    // No nodding on speech + pause while reduced motion is enabled.
    await user.click(startButton());
    await speakAndPause(advance);
    expect(figure()).not.toHaveAttribute("data-nodding", "true");

    // When reduced motion turns off, live cues resume; turning it back on clears them immediately.
    act(() => {
      mediaQuery.matches = false;
      for (const listener of listeners) listener();
    });
    await speakAndPause(advance);
    expect(figure()).toHaveAttribute("data-nodding", "true");

    act(() => {
      mediaQuery.matches = true;
      for (const listener of listeners) listener();
    });
    expect(figure()).not.toHaveAttribute("data-nodding", "true");
  });

  it("closes the interviewer AudioContext on hide and unmount in video mode and degrades gracefully without AudioContext", async () => {
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />
      </Activity>
    );
    const { rerender, unmount } = render(page("visible"));
    await waitFor(() => expect(FakeAudioContext.instances).toHaveLength(1));

    rerender(page("hidden"));
    expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1);

    rerender(page("visible"));
    await waitFor(() => expect(FakeAudioContext.instances).toHaveLength(2));

    unmount();
    expect(FakeAudioContext.instances[1].close).toHaveBeenCalledTimes(1);

    // Without AudioContext, Virtual Interviewer still renders cleanly without throwing.
    vi.stubGlobal("AudioContext", undefined);
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={true} />);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.getByText("Interviewer")).toBeInTheDocument();
  });

  it("keeps recording and uploads cleanly if AudioContext construction throws when toggling Virtual Interviewer mid-recording", async () => {
    vi.stubGlobal(
      "AudioContext",
      class ThrowingAudioContext {
        constructor() {
          throw new DOMException("The number of hardware contexts reached maximum.", "NotSupportedError");
        }
      },
    );

    const user = userEvent.setup();
    render(<RecordSession topic={topic} speakSeconds={60} mode="video" interviewer={false} />);
    await waitFor(() => expect(startButton()).toBeEnabled());

    await user.click(startButton());
    expect(FakeMediaRecorder.instances).toHaveLength(1);
    expect(FakeMediaRecorder.instances[0].state).toBe("recording");

    // Enabling Virtual Interviewer mid-recording requests a mic feed; a throwing AudioContext must not abort the take.
    await user.click(screen.getByRole("button", { name: "Virtual Interviewer" }));
    expect(screen.getByText("Interviewer")).toBeInTheDocument();
    expect(FakeMediaRecorder.instances[0].state).toBe("recording");

    await user.click(screen.getByRole("button", { name: "Stop and save" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library/rec-9"));
  });
});
