import { describe, expect, it } from "vitest";

import { parseSetup, practiceAgainHref, recordingMode, setupHref } from "./practice";

const topicId = "6f1c2a4e-8b1d-4c3a-9e2f-1a2b3c4d5e6f";

describe("parseSetup", () => {
  it("reads the topic, speaking time and mode from the query", () => {
    expect(parseSetup({ topic: topicId, speak: "300", mode: "audio" })).toEqual({
      topicId,
      speakSeconds: 300,
      mode: "audio",
    });
  });

  it("reads an unlimited speaking time as null", () => {
    expect(parseSetup({ speak: "unlimited" })).toEqual({ speakSeconds: null });
  });

  it.each([
    ["1", 120],
    ["90", 120],
    ["210", 120],
    ["211", 300],
    ["450", 300],
    ["451", 600],
    ["99999", 600],
  ])("moves a speaking time of %s to the nearest on offer, %i", (speak, expected) => {
    expect(parseSetup({ topic: topicId, speak, mode: "video" }).speakSeconds).toBe(expected);
  });

  it("leaves out anything missing", () => {
    expect(parseSetup({})).toEqual({});
  });

  it.each([
    ["a non-uuid topic", { topic: "nope" }],
    ["a repeated topic", { topic: [topicId, topicId] }],
    ["a non-numeric speaking time", { speak: "long" }],
    ["an empty speaking time", { speak: "" }],
    ["an unlimited speaking time in the wrong case", { speak: "Unlimited" }],
    ["an unknown mode", { mode: "screen" }],
    ["a mode in the wrong case", { mode: "Audio" }],
  ])("leaves out %s", (_name, query) => {
    expect(parseSetup(query)).toEqual({});
  });
});

describe("setupHref", () => {
  const setup = { topicId, speakSeconds: 300, mode: "audio" } as const;

  it("builds a link to the given page with the setup in the query", () => {
    expect(setupHref("/practice/record", setup)).toBe(`/practice/record?topic=${topicId}&speak=300&mode=audio`);
  });

  it("spells no time limit as unlimited", () => {
    expect(setupHref("/practice", { ...setup, speakSeconds: null })).toBe(
      `/practice?topic=${topicId}&speak=unlimited&mode=audio`,
    );
  });

  it.each([300, null])("round-trips a speaking time of %s through parseSetup", (speakSeconds) => {
    const url = new URL(setupHref("/practice", { ...setup, speakSeconds }), "http://localhost");
    expect(parseSetup(Object.fromEntries(url.searchParams))).toEqual({ ...setup, speakSeconds });
  });
});

describe("recordingMode", () => {
  it.each([
    ["audio/webm", "audio"],
    ["audio/mp4", "audio"],
    ["Audio/WebM;codecs=opus", "audio"],
    ["video/webm", "video"],
    ["video/mp4;codecs=avc1", "video"],
  ])("treats %s as %s", (mimeType, expected) => {
    expect(recordingMode(mimeType)).toBe(expected);
  });
});

describe("practiceAgainHref", () => {
  const recording = { topicId, durationSeconds: 280, mimeType: "audio/webm" };

  it("links to setup with the recording's topic, the speaking time nearest its duration and its mode", () => {
    expect(practiceAgainHref(recording)).toBe(`/practice?topic=${topicId}&speak=300&mode=audio`);
  });

  it.each([
    [0, 120],
    [100, 120],
    [211, 300],
    [451, 600],
    [7200, 600],
  ])("turns a duration of %is into the nearest timed speaking time, %i", (durationSeconds, expected) => {
    const url = new URL(practiceAgainHref({ ...recording, durationSeconds }), "http://localhost");
    expect(url.searchParams.get("speak")).toBe(String(expected));
  });

  it("takes video mode from a video recording", () => {
    const url = new URL(practiceAgainHref({ ...recording, mimeType: "video/mp4" }), "http://localhost");
    expect(url.searchParams.get("mode")).toBe("video");
  });
});
