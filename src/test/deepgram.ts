import { vi } from "vitest";

import type { TranscriptWord } from "@/db/schema";

export type DeepgramWord = Omit<TranscriptWord, "punctuated_word"> & { punctuated_word?: string };

export const DEFAULT_DEEPGRAM_WORDS: TranscriptWord[] = [
  { word: "um", punctuated_word: "Um,", start: 0.1, end: 0.3, confidence: 0.91 },
  { word: "hello", punctuated_word: "hello.", start: 0.4, end: 0.9, confidence: 0.99 },
];

export function deepgramResponse({
  transcript = "Um, hello.",
  words = DEFAULT_DEEPGRAM_WORDS,
  duration = 1.25,
}: {
  transcript?: string;
  words?: DeepgramWord[];
  duration?: number | null;
} = {}) {
  return {
    ...(duration === null ? {} : { metadata: { duration } }),
    results: {
      channels: [{ alternatives: [{ transcript, confidence: 0.95, words }] }],
    },
  };
}

export function stubDeepgram(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
