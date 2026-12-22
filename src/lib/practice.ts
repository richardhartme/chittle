import { z } from "zod";

import { isUuid } from "@/lib/forms";

export type Mode = "video" | "audio";

/** How long the speaker means to talk for, in seconds, or null for no time limit. */
export type SpeakSeconds = number | null;

type PracticeSetup = {
  topicId: string;
  speakSeconds: SpeakSeconds;
  mode: Mode;
  storyId?: string;
  targetRoleId?: string | null;
  interviewer?: boolean;
};

/** The part of a topic the practice pages show and pass around. */
export type TopicSummary = { id: string; text: string };

/** The part of a story the practice pages show and pass around. */
export type StorySummary = { id: string; title: string };

/** An attached Story with its core S/T/A/R bullets for the record screen's cue card. */
export type StoryCueCard = StorySummary & {
  situation: string;
  task: string;
  action: string;
  result: string;
};

/** The part of a Target Role the practice pages show and pass around. */
export type TargetRoleSummary = { id: string; title: string; company: string | null };

/** Display label for a Target Role, e.g. "Staff Engineer · Acme" or "Staff Engineer". */
export function targetRoleLabel(role: { title: string; company: string | null }): string {
  const company = role.company?.trim();
  return company ? `${role.title} · ${company}` : role.title;
}

type SearchParams = Record<string, string | string[] | undefined>;

/** The speaking times on offer, shortest first, then no time limit. */
export const SPEAK_TIMES: readonly SpeakSeconds[] = [120, 300, 600, null];

export const DEFAULT_SPEAK_SECONDS = 120;

/** How the query string spells no time limit. */
const UNLIMITED = "unlimited";

/** How long a custom topic's text may be, after trimming. */
export const CUSTOM_TOPIC_LENGTH = { min: 3, max: 300 } as const;

/** A custom topic's text: trimmed, then held to `CUSTOM_TOPIC_LENGTH`. */
export const customTopicText = z
  .string()
  .trim()
  .min(CUSTOM_TOPIC_LENGTH.min, `Write a topic of at least ${CUSTOM_TOPIC_LENGTH.min} characters.`)
  .max(CUSTOM_TOPIC_LENGTH.max, `Keep the topic to ${CUSTOM_TOPIC_LENGTH.max} characters or fewer.`);

/** The timed speaking time on offer nearest to `seconds`. Ties go to the shorter one. */
function nearestSpeakTime(seconds: number): number {
  const timed = SPEAK_TIMES.filter((time) => time !== null);
  return timed.reduce((best, time) => (Math.abs(time - seconds) < Math.abs(best - seconds) ? time : best));
}

export function isMode(value: unknown): value is Mode {
  return value === "video" || value === "audio";
}

export const VIRTUAL_INTERVIEWER_KEY = "chittle:virtual-interviewer";

/** The last Virtual Interviewer choice remembered in this browser, or null when unset/unavailable. */
export function readStoredInterviewer(): boolean | null {
  try {
    const value = localStorage.getItem(VIRTUAL_INTERVIEWER_KEY);
    if (value === "1") return true;
    if (value === "0") return false;
    return null;
  } catch {
    return null;
  }
}

/** Remembers the speaker's Virtual Interviewer choice in this browser, ignoring storage errors. */
export function storeInterviewer(enabled: boolean) {
  try {
    localStorage.setItem(VIRTUAL_INTERVIEWER_KEY, enabled ? "1" : "0");
  } catch {
    // Not remembered; the choice still applies to this session.
  }
}

/**
 * Reads a practice setup from the query string. Each field is present only when its value is
 * usable, so callers choose their own fallbacks. A speaking time is "unlimited" or a number of
 * seconds, which is moved to the nearest one on offer, so older links still work.
 */
export function parseSetup(query: SearchParams): Partial<PracticeSetup> {
  const setup: Partial<PracticeSetup> = {};
  const { topic, speak, mode, story, role, interviewer } = query;

  if (isUuid(topic)) setup.topicId = topic;
  if (speak === UNLIMITED) setup.speakSeconds = null;
  else if (typeof speak === "string" && speak.trim() !== "" && Number.isFinite(Number(speak))) {
    setup.speakSeconds = nearestSpeakTime(Number(speak));
  }
  if (isMode(mode)) setup.mode = mode;
  if (isUuid(story)) setup.storyId = story;
  if (isUuid(role)) setup.targetRoleId = role;
  if (interviewer === "1") setup.interviewer = true;
  else if (interviewer === "0") setup.interviewer = false;
  return setup;
}

/** A link to `path` carrying the setup in its query string, in the form `parseSetup` reads. */
export function setupHref(path: string, setup: PracticeSetup): string {
  const query = new URLSearchParams({
    topic: setup.topicId,
    speak: setup.speakSeconds === null ? UNLIMITED : String(setup.speakSeconds),
    mode: setup.mode,
  });
  if (setup.storyId) query.set("story", setup.storyId);
  if (setup.targetRoleId) query.set("role", setup.targetRoleId);
  if (setup.interviewer !== undefined) query.set("interviewer", setup.interviewer ? "1" : "0");
  return `${path}?${query}`;
}

/** Whether a recording with this MIME type is audio only or video (with audio). */
export function recordingMode(mimeType: string): Mode {
  return mimeType.trim().toLowerCase().startsWith("audio/") ? "audio" : "video";
}

/**
 * A link to setup for a retake of a recording: the same topic, story (if any), Target Role (if
 * attached) and mode, with the timed speaking time on offer nearest to how long the recording ran.
 */
export function practiceAgainHref(recording: {
  topicId: string;
  durationSeconds: number;
  mimeType: string;
  storyId?: string | null;
  targetRoleId?: string | null;
}): string {
  return setupHref("/practice", {
    topicId: recording.topicId,
    speakSeconds: nearestSpeakTime(recording.durationSeconds),
    mode: recordingMode(recording.mimeType),
    ...(recording.storyId ? { storyId: recording.storyId } : {}),
    targetRoleId: recording.targetRoleId ?? undefined,
  });
}

/** Display order for interview categories on the Practice setup page. */
const CATEGORY_DISPLAY_ORDER = ["intro-pitch", "behavioural", "opinion-case", "project-walkthrough"] as const;

/** Sorts categories into the canonical interview flow order, with any unknown slugs alphabetically after. */
export function sortCategories<T extends { slug: string; name: string }>(rows: readonly T[]): T[] {
  const rank = (slug: string) => {
    const idx = CATEGORY_DISPLAY_ORDER.indexOf(slug as (typeof CATEGORY_DISPLAY_ORDER)[number]);
    return idx === -1 ? CATEGORY_DISPLAY_ORDER.length : idx;
  };
  return [...rows].sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
}
