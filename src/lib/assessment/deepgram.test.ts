import { afterEach, describe, expect, it, vi } from "vitest";

import { deepgramResponse, stubDeepgram } from "@/test/deepgram";
import { streamOf, withTempStorage } from "@/test/storage";

import { transcribe } from "./deepgram";
import { AssessmentError } from "./errors";

const temp = withTempStorage();

afterEach(() => vi.restoreAllMocks());

async function storeSample(key = "user-1/sample.webm", contents = "audio-bytes") {
  await temp.storage().put(key, streamOf(contents));
  return { storageKey: key, mimeType: "audio/webm" };
}

describe("transcribe", () => {
  it("falls back to the last word's end timestamp when metadata.duration is missing", async () => {
    const recording = await storeSample();
    stubDeepgram(
      deepgramResponse({
        duration: null,
        transcript: "Hello world.",
        words: [
          { word: "hello", punctuated_word: "Hello", start: 0.2, end: 0.6, confidence: 0.98 },
          { word: "world", punctuated_word: "world.", start: 0.7, end: 2.45, confidence: 0.99 },
        ],
      }),
    );

    const data = await transcribe(recording, "dg-key");

    expect(data).toEqual({
      text: "Hello world.",
      words: [
        { word: "hello", punctuated_word: "Hello", start: 0.2, end: 0.6, confidence: 0.98 },
        { word: "world", punctuated_word: "world.", start: 0.7, end: 2.45, confidence: 0.99 },
      ],
      audioSeconds: 2.45,
    });
  });

  it.each([
    [403, "Your Deepgram key isn't allowed to use Nova-3 transcription."],
    [413, "Deepgram couldn't read the recording's audio."],
    [415, "Deepgram couldn't read the recording's audio."],
    [422, "Deepgram couldn't read the recording's audio."],
  ])("maps HTTP %i responses to a user-facing AssessmentError", async (status, expectedMessage) => {
    const recording = await storeSample();
    stubDeepgram({ err_msg: "failed" }, status);

    await expect(transcribe(recording, "dg-key")).rejects.toThrow(new AssessmentError(expectedMessage));
  });

  it("throws a clear AssessmentError when the stored recording file is empty", async () => {
    const recording = await storeSample("user-1/empty.webm", "");

    await expect(transcribe(recording, "dg-key")).rejects.toThrow(
      new AssessmentError("The recording's file is empty."),
    );
  });

  it("throws a clear AssessmentError when Deepgram returns malformed JSON", async () => {
    const recording = await storeSample();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not-json{{{", { status: 200 })));

    await expect(transcribe(recording, "dg-key")).rejects.toThrow(
      new AssessmentError("Chittle couldn't read Deepgram's reply. Try again."),
    );
  });

  it("throws a clear AssessmentError when Deepgram's JSON does not match the expected schema", async () => {
    const recording = await storeSample();
    stubDeepgram({ unexpected: true }, 200);

    await expect(transcribe(recording, "dg-key")).rejects.toThrow(
      new AssessmentError("Chittle couldn't read Deepgram's reply. Try again."),
    );
  });
});
