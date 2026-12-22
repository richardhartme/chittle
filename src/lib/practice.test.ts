import { describe, expect, it } from "vitest";

import {
  parseSetup,
  practiceAgainHref,
  recordingMode,
  setupHref,
  setupKey,
  sortCategories,
  targetRoleLabel,
} from "./practice";

const topicId = "6f1c2a4e-8b1d-4c3a-9e2f-1a2b3c4d5e6f";
const storyId = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const roleId = "2d4f6a8c-1b3e-4f5a-8c7d-9e0f1a2b3c4d";

describe("parseSetup", () => {
  it("reads the topic, speaking time, mode, optional story and target role from the query", () => {
    expect(parseSetup({ topic: topicId, speak: "300", mode: "audio", role: roleId })).toEqual({
      topicId,
      speakSeconds: 300,
      mode: "audio",
      targetRoleId: roleId,
    });
    expect(parseSetup({ topic: topicId, speak: "300", mode: "audio", story: storyId })).toEqual({
      topicId,
      speakSeconds: 300,
      mode: "audio",
      storyId,
    });
    expect(parseSetup({ interviewer: "1" })).toEqual({ interviewer: true });
    expect(parseSetup({ interviewer: "0" })).toEqual({ interviewer: false });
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
    ["a non-uuid story", { story: "nope" }],
    ["a repeated story", { story: [storyId, storyId] }],
    ["a non-uuid role", { role: "nope" }],
    ["a repeated role", { role: [roleId, roleId] }],
    ["an invalid interviewer string", { interviewer: "true" }],
    ["an invalid interviewer word", { interviewer: "false" }],
    ["an out-of-range interviewer number", { interviewer: "2" }],
    ["an empty interviewer value", { interviewer: "" }],
    ["a repeated interviewer param", { interviewer: ["1", "1"] }],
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

  it("includes and round-trips an attached storyId", () => {
    const href = setupHref("/practice/record", { ...setup, storyId });
    expect(href).toBe(`/practice/record?topic=${topicId}&speak=300&mode=audio&story=${storyId}`);
    const url = new URL(href, "http://localhost");
    expect(parseSetup(Object.fromEntries(url.searchParams))).toEqual({ ...setup, storyId });
  });

  it("includes role when targetRoleId is set and round-trips through parseSetup", () => {
    const href = setupHref("/practice/record", { ...setup, targetRoleId: roleId });
    expect(href).toBe(`/practice/record?topic=${topicId}&speak=300&mode=audio&role=${roleId}`);
    const url = new URL(href, "http://localhost");
    expect(parseSetup(Object.fromEntries(url.searchParams))).toEqual({ ...setup, targetRoleId: roleId });
  });

  it("omits role when targetRoleId is null", () => {
    expect(setupHref("/practice/record", { ...setup, targetRoleId: null })).toBe(
      `/practice/record?topic=${topicId}&speak=300&mode=audio`,
    );
  });

  it.each([
    [true, "1"],
    [false, "0"],
  ])("includes interviewer=%s and round-trips through parseSetup", (interviewer, param) => {
    const href = setupHref("/practice/record", { ...setup, interviewer });
    expect(href).toBe(`/practice/record?topic=${topicId}&speak=300&mode=audio&interviewer=${param}`);
    const url = new URL(href, "http://localhost");
    expect(parseSetup(Object.fromEntries(url.searchParams))).toEqual({ ...setup, interviewer });
  });

  it("omits interviewer when unset", () => {
    expect(setupHref("/practice/record", { ...setup, interviewer: undefined })).toBe(
      `/practice/record?topic=${topicId}&speak=300&mode=audio`,
    );
  });
});

describe("setupKey", () => {
  it("produces distinct keys when any setup field changes", () => {
    const base = {
      topicId,
      speakSeconds: 120,
      mode: "video" as const,
      storyId,
      targetRoleId: roleId,
      interviewer: false,
    };

    expect(setupKey(base)).toBe(setupKey({ ...base }));
    expect(setupKey({ ...base, speakSeconds: null })).not.toBe(setupKey({ ...base, speakSeconds: undefined }));
    expect(setupKey({ ...base, interviewer: true })).not.toBe(setupKey(base));
    expect(setupKey({ ...base, interviewer: undefined })).not.toBe(setupKey(base));
    expect(setupKey({ ...base, storyId: undefined })).not.toBe(setupKey(base));
    expect(setupKey({ ...base, targetRoleId: undefined })).not.toBe(setupKey(base));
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

  it("carries over an attached storyId and omits it when null", () => {
    expect(practiceAgainHref({ ...recording, storyId })).toBe(
      `/practice?topic=${topicId}&speak=300&mode=audio&story=${storyId}`,
    );
    expect(practiceAgainHref({ ...recording, storyId: null })).toBe(`/practice?topic=${topicId}&speak=300&mode=audio`);
  });

  it("carries the recording's targetRoleId when attached", () => {
    const href = practiceAgainHref({ ...recording, targetRoleId: roleId });
    expect(href).toBe(`/practice?topic=${topicId}&speak=300&mode=audio&role=${roleId}`);
  });
});

describe("targetRoleLabel", () => {
  it("formats title and company when company is present", () => {
    expect(targetRoleLabel({ title: "Staff Engineer", company: "Acme" })).toBe("Staff Engineer · Acme");
  });

  it("returns just the title when company is null or blank", () => {
    expect(targetRoleLabel({ title: "Staff Engineer", company: null })).toBe("Staff Engineer");
    expect(targetRoleLabel({ title: "Staff Engineer", company: "   " })).toBe("Staff Engineer");
  });
});

describe("sortCategories", () => {
  it("orders interview categories as Intro & Pitch, Behavioural, Opinion / Case, Project / Technical Walkthrough", () => {
    const sorted = sortCategories([
      { slug: "project-walkthrough", name: "Project / Technical Walkthrough" },
      { slug: "behavioural", name: "Behavioural" },
      { slug: "opinion-case", name: "Opinion / Case" },
      { slug: "intro-pitch", name: "Intro & Pitch" },
    ]);
    expect(sorted.map((c) => c.slug)).toEqual(["intro-pitch", "behavioural", "opinion-case", "project-walkthrough"]);
  });

  it("places any unrecognised categories alphabetically after the canonical four", () => {
    const sorted = sortCategories([
      { slug: "zebra", name: "Zebra" },
      { slug: "alpha", name: "Alpha" },
      { slug: "behavioural", name: "Behavioural" },
      { slug: "intro-pitch", name: "Intro & Pitch" },
    ]);
    expect(sorted.map((c) => c.slug)).toEqual(["intro-pitch", "behavioural", "alpha", "zebra"]);
  });
});
