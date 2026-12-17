import type { DimensionKey } from "@/lib/assessment/dimensions";

/**
 * The sample the landing page follows from a first attempt to a retake. The words and the judged
 * scores are those of the demo account (src/db/seed-demo.ts); the measured scores are illustrative.
 */
export const SAMPLE_QUESTION = "Tell me about a time you led a team through a difficult situation.";

type Scores = Record<DimensionKey, number>;

export const FIRST_ATTEMPT: Scores = {
  substance: 102,
  structure: 100,
  conciseness: 96,
  confidence: 46,
  pronunciation: 120,
  fillerRate: 48,
  pace: 79,
};

export const RETAKE: Scores = {
  substance: 176,
  structure: 170,
  conciseness: 126,
  confidence: 88,
  pronunciation: 121,
  fillerRate: 112,
  pace: 84,
};

export const total = (scores: Scores) => Object.values(scores).reduce((sum, score) => sum + score, 0);
