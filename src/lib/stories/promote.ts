import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { assessments, recordings, stories, targetRoles, topics, transcripts, type Story } from "@/db/schema";
import { COMPETENCY_IDS, isCompetencyId, type CompetencyId } from "@/lib/competencies";

import { STORY_LIMITS, storyInputSchema, type StoryInput } from "./constants";

export type IdealVersionStep = { step: string; text: string };

export type StoryDraftSource = {
  topic: string;
  idealVersion: readonly IdealVersionStep[] | null;
  transcript: string | null;
  targetRoleCompetencies: readonly CompetencyId[];
};

const PROMPT_PREFIXES = [
  /^tell me about a time when you\s+/i,
  /^tell me about a time you\s+/i,
  /^tell me about a time\s+/i,
  /^tell me about\s+/i,
  /^describe a situation where you\s+/i,
  /^describe a time when you\s+/i,
  /^describe a time you\s+/i,
  /^describe a time\s+/i,
  /^describe\s+/i,
  /^give me an example of a time when you\s+/i,
  /^give me an example of\s+/i,
  /^walk me through a time when you\s+/i,
  /^walk me through\s+/i,
  /^share a time when you\s+/i,
  /^share an example of\s+/i,
];

const COMPETENCY_KEYWORDS: Record<CompetencyId, readonly RegExp[]> = {
  ownership: [
    /\bownership\b/i,
    /\baccountab(?:le|ility)\b/i,
    /\btook responsibility\b/i,
    /\bstepped up\b/i,
    /\bon-call\b/i,
    /\bincident\b/i,
    /\bproactive\b/i,
    /\bend-to-end\b/i,
    /\bowned\b/i,
  ],
  conflict: [
    /\bconflict\b/i,
    /\bdisagree(?:d|ment)?\b/i,
    /\bpush\s?back\b/i,
    /\bdebate\b/i,
    /\balign(?:ed|ment)?\b/i,
    /\btension\b/i,
    /\bconvince\b/i,
    /\bcompromise\b/i,
    /\bstakeholder\b/i,
  ],
  failure: [
    /\bfail(?:ed|ure)?\b/i,
    /\bmistake\b/i,
    /\bwrong\b/i,
    /\bpost-?mortem\b/i,
    /\bretrospective\b/i,
    /\blesson\b/i,
    /\blearned\b/i,
    /\boutage\b/i,
    /\bmissed\b/i,
    /\bslipped\b/i,
  ],
  leadership: [
    /\blead(?:ership)?\b/i,
    /\bled\b/i,
    /\binfluence(?:d)?\b/i,
    /\bvision\b/i,
    /\bdirection\b/i,
    /\brallied\b/i,
    /\bchampioned\b/i,
    /\binitiative\b/i,
    /\bspearheaded\b/i,
  ],
  ambiguity: [
    /\bambiguit(?:y|ies)\b/i,
    /\bambiguous\b/i,
    /\btrade-?offs?\b/i,
    /\buncertain(?:ty)?\b/i,
    /\bunclear\b/i,
    /\bincomplete\b/i,
    /\bconstraint\b/i,
    /\bprioriti[sz]e(?:d)?\b/i,
  ],
  technical_depth: [
    /\barchitectur(?:e|al)\b/i,
    /\bsystem\b/i,
    /\bdatabase\b/i,
    /\blatency\b/i,
    /\bperformance\b/i,
    /\bmigrat(?:e|ed|ion)\b/i,
    /\bscal(?:e|ing)\b/i,
    /\bdistributed\b/i,
    /\bsharding\b/i,
    /\binfrastructure\b/i,
    /\bdebugging\b/i,
  ],
  execution: [
    /\bdeadline\b/i,
    /\bpressure\b/i,
    /\burgent\b/i,
    /\bshipped\b/i,
    /\bdelivered\b/i,
    /\blaunch(?:ed)?\b/i,
    /\brollout\b/i,
    /\bmilestone\b/i,
    /\bschedule\b/i,
    /\bproduction\b/i,
  ],
  collaboration: [
    /\bcross-team\b/i,
    /\bcross-functional\b/i,
    /\bpartnered\b/i,
    /\bcollaborat(?:e|ed|ion)\b/i,
    /\bboth teams\b/i,
    /\btwo teams\b/i,
    /\bunblock\b/i,
    /\bdependenc(?:y|ies)\b/i,
    /\bpaired\b/i,
  ],
  impact: [
    /\bimpact\b/i,
    /\brevenue\b/i,
    /\bconversion\b/i,
    /\bcustomers?\b/i,
    /\busers?\b/i,
    /\bmetrics?\b/i,
    /\breduced\b/i,
    /\bincreased\b/i,
    /\bcut\b/i,
    /\bsaved\b/i,
    /\d+\s?%/,
    /\bpercent\b/i,
  ],
  growth: [
    /\bmentor(?:ed|ing)?\b/i,
    /\bfeedback\b/i,
    /\bcoach(?:ed|ing)?\b/i,
    /\bonboarding\b/i,
    /\bjunior\b/i,
    /\bhiring\b/i,
    /\bgrowth\b/i,
    /\bcareer\b/i,
    /\bteammate\b/i,
  ],
};

const MAX_SUGGESTED_COMPETENCIES = 3;

function deriveTitle(topic: string): string {
  const cleaned = topic.trim().replace(/[?.!]+$/, "");
  let title = cleaned;
  for (const prefix of PROMPT_PREFIXES) {
    if (prefix.test(title)) {
      title = title.replace(prefix, "").trim();
      break;
    }
  }
  const base = title || cleaned || "Untitled story";
  const capitalised = base.charAt(0).toUpperCase() + base.slice(1);
  return capitalised.slice(0, STORY_LIMITS.title).trim();
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function toBullets(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const sentences = splitSentences(trimmed);
  if (sentences.length === 0) return "";
  return sentences
    .map((sentence) => (sentence.startsWith("- ") ? sentence : `- ${sentence}`))
    .join("\n")
    .slice(0, STORY_LIMITS.note)
    .trim();
}

type StarKey = "situation" | "task" | "action" | "result";

const STEP_TO_STAR: Record<string, StarKey> = {
  situation: "situation",
  context: "situation",
  present: "situation",
  point: "situation",
  task: "task",
  "trade-offs": "task",
  tradeoffs: "task",
  past: "task",
  reason: "task",
  action: "action",
  execution: "action",
  example: "action",
  result: "result",
  outcome: "result",
  "future / why this role": "result",
  future: "result",
  "point restated": "result",
};

const POSITIONAL_STAR: readonly StarKey[] = ["situation", "task", "action", "result"];

function starFromIdealVersion(idealVersion: readonly IdealVersionStep[]): Record<StarKey, string> {
  const buckets: Record<StarKey, string[]> = { situation: [], task: [], action: [], result: [] };

  idealVersion.forEach((entry, index) => {
    const text = entry.text.trim();
    if (!text) return;
    const key = STEP_TO_STAR[entry.step.trim().toLowerCase()] ?? POSITIONAL_STAR[Math.min(index, 3)];
    buckets[key].push(text);
  });

  return {
    situation: toBullets(buckets.situation.join(" ")),
    task: toBullets(buckets.task.join(" ")),
    action: toBullets(buckets.action.join(" ")),
    result: toBullets(buckets.result.join(" ")),
  };
}

function starFromTranscript(transcript: string): Record<StarKey, string> {
  const sentences = splitSentences(transcript);
  if (sentences.length === 0) {
    return { situation: "", task: "", action: "", result: "" };
  }
  if (sentences.length === 1) {
    return { situation: toBullets(sentences[0]), task: "", action: "", result: "" };
  }
  if (sentences.length === 2) {
    return { situation: toBullets(sentences[0]), task: "", action: toBullets(sentences[1]), result: "" };
  }
  if (sentences.length === 3) {
    return {
      situation: toBullets(sentences[0]),
      task: "",
      action: toBullets(sentences[1]),
      result: toBullets(sentences[2]),
    };
  }

  const total = sentences.length;
  const sEnd = Math.max(1, Math.round(total * 0.2));
  const tEnd = Math.max(sEnd + 1, Math.round(total * 0.35));
  const aEnd = Math.max(tEnd + 1, total - Math.max(1, Math.round(total * 0.2)));

  return {
    situation: toBullets(sentences.slice(0, sEnd).join(" ")),
    task: toBullets(sentences.slice(sEnd, tEnd).join(" ")),
    action: toBullets(sentences.slice(tEnd, aEnd).join(" ")),
    result: toBullets(sentences.slice(aEnd).join(" ")),
  };
}

function suggestCompetencies(searchText: string, targetRoleCompetencies: readonly CompetencyId[]): CompetencyId[] {
  const scored: { id: CompetencyId; score: number }[] = [];

  for (const id of COMPETENCY_IDS) {
    const patterns = COMPETENCY_KEYWORDS[id];
    let score = 0;
    for (const pattern of patterns) {
      if (pattern.test(searchText)) score += 1;
    }
    if (score > 0) scored.push({ id, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const matched = scored.slice(0, MAX_SUGGESTED_COMPETENCIES).map((item) => item.id);
  if (matched.length > 0) return matched;

  const roleFallback = targetRoleCompetencies.find((id) => isCompetencyId(id));
  return roleFallback ? [roleFallback] : [];
}

/**
 * Deterministically builds a pre-filled Story draft from a recording's topic, assessment
 * `idealVersion` (or raw transcript fallback), and optional Target Role competencies.
 */
export function buildStoryDraftFromRecording(source: StoryDraftSource): StoryInput {
  const hasIdeal = Boolean(source.idealVersion && source.idealVersion.length > 0);
  const star = hasIdeal
    ? starFromIdealVersion(source.idealVersion!)
    : source.transcript
      ? starFromTranscript(source.transcript)
      : { situation: "", task: "", action: "", result: "" };

  const textParts = [
    source.topic,
    ...(source.idealVersion?.map((entry) => entry.text) ?? []),
    source.transcript ?? "",
  ].filter(Boolean);

  const competencies = suggestCompetencies(textParts.join("\n"), source.targetRoleCompetencies);

  return storyInputSchema.parse({
    title: deriveTitle(source.topic),
    situation: star.situation,
    task: star.task,
    action: star.action,
    result: star.result,
    competencies,
    readiness: "draft",
  });
}

export type PrepareStoryDraftResult =
  | { ok: true; draft: StoryInput }
  | { ok: false; reason: "not_found" | "already_linked" };

/**
 * Loads an owned unlinked recording and prepares a pre-filled Story draft from its assessment's
 * ideal version (or transcript fallback). Strictly scoped to `userId`.
 */
export async function prepareStoryDraft(userId: string, recordingId: string): Promise<PrepareStoryDraftResult> {
  if (!z.uuid().safeParse(recordingId).success) return { ok: false, reason: "not_found" };

  const [row] = await db
    .select({
      storyId: recordings.storyId,
      topic: topics.text,
      transcript: transcripts.text,
      result: assessments.result,
      roleBrief: targetRoles.roleBrief,
    })
    .from(recordings)
    .innerJoin(topics, eq(topics.id, recordings.topicId))
    .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
    .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
    .leftJoin(targetRoles, and(eq(targetRoles.id, recordings.targetRoleId), eq(targetRoles.userId, userId)))
    .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));

  if (!row) return { ok: false, reason: "not_found" };
  if (row.storyId !== null) return { ok: false, reason: "already_linked" };

  const idealVersion = row.result?.judged?.coachInsights?.idealVersion ?? null;
  const targetRoleCompetencies = row.roleBrief?.competencies.map((c) => c.competencyId) ?? [];

  return {
    ok: true,
    draft: buildStoryDraftFromRecording({
      topic: row.topic,
      idealVersion,
      transcript: row.transcript ?? null,
      targetRoleCompetencies,
    }),
  };
}

export type PromoteRecordingResult = { ok: true; story: Story } | { ok: false; reason: "not_found" | "already_linked" };

/**
 * Atomically creates a new Story owned by `userId` and links an unlinked owned recording to it.
 * Rejects missing, other-user, or already-linked recordings without creating a Story.
 */
export async function promoteRecordingToStory(
  userId: string,
  recordingId: string,
  input: StoryInput,
): Promise<PromoteRecordingResult> {
  if (!z.uuid().safeParse(recordingId).success) return { ok: false, reason: "not_found" };

  const parsed = storyInputSchema.parse(input);

  return db.transaction(async (tx) => {
    const [recording] = await tx
      .select({ id: recordings.id, storyId: recordings.storyId })
      .from(recordings)
      .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId)));

    if (!recording) return { ok: false, reason: "not_found" } as const;
    if (recording.storyId !== null) return { ok: false, reason: "already_linked" } as const;

    const [story] = await tx
      .insert(stories)
      .values({
        userId,
        title: parsed.title,
        situation: parsed.situation,
        task: parsed.task,
        action: parsed.action,
        result: parsed.result,
        competencies: parsed.competencies,
        readiness: parsed.readiness,
      })
      .returning();

    const updated = await tx
      .update(recordings)
      .set({ storyId: story.id })
      .where(and(eq(recordings.id, recordingId), eq(recordings.userId, userId), isNull(recordings.storyId)))
      .returning({ id: recordings.id });

    if (updated.length === 0) {
      // Another request linked the recording concurrently; roll back the inserted story.
      await tx.delete(stories).where(eq(stories.id, story.id));
      return { ok: false, reason: "already_linked" } as const;
    }

    return { ok: true, story } as const;
  });
}
