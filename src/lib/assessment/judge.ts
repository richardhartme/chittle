import { AuthenticationError } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/beta/messages/messages";

import { askClaude, FALLBACK_BETA, replyText } from "@/lib/claude";
import { COMPETENCY_BY_ID } from "@/lib/competencies";
import type { CastFocusVote } from "@/lib/focus-votes";
import { focusVotesSection } from "@/lib/focus-votes/prompt";
import { formatDuration } from "@/lib/format";
import { FRAMEWORKS, type FrameworkId } from "@/lib/frameworks";
import type { RoleBrief } from "@/lib/roles/types";

import { DIMENSIONS } from "./dimensions";
import { AssessmentError } from "./errors";
import { coachInsightsSchema, scoringSchema, type Judgement } from "./judgement";
import type { Measurement } from "./measure";

/** Fixed, so assessments stay comparable. Changing it means bumping the scoring version. */
export const JUDGE_MODEL = "claude-opus-5-5";
/** Opus 5.5 defaults to medium; judging an answer against a rubric is worth the deeper thinking. */
export const JUDGE_EFFORT = "high";
/** Large enough that a long answer's feedback is never cut off, so the request streams. */
const MAX_TOKENS = 64_000;
/**
 * Shorter than the 5 minutes after which a pending assessment counts as stale, so a slow request is
 * recorded as failed rather than outliving its claim. With no automatic retries for the same reason:
 * the speaker can press Retry.
 */
const TIMEOUT_MS = 4 * 60 * 1000;

export type JudgeTargetRole = {
  title: string;
  company: string | null;
  seniorityLevel: string;
  jobDescription: string;
  roleBrief: RoleBrief | null;
};

export type JudgeStory = {
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
};

export type JudgeInput = {
  topic: string;
  category: string;
  framework: FrameworkId;
  transcript: string;
  durationSeconds: number;
  measured: Measurement;
  /** The speaker's recent focus votes on earlier areas to improve, newest first. */
  focusVotes: CastFocusVote[];
  /** Optional Target Role attached to the recording, used to calibrate Substance & Role Fit and Bar Signal. */
  targetRole?: JudgeTargetRole | null;
  /** Optional Speaker Profile (Resume / Background) for career context. */
  resumeText?: string | null;
  /** Optional Story Bank entry attached to the recording, used to judge question-framing adaptation. */
  story?: JudgeStory | null;
};

const scoringFormat = betaZodOutputFormat(scoringSchema);
const coachFormat = betaZodOutputFormat(coachInsightsSchema);

const rubric = (["substance", "structure", "conciseness", "confidence"] as const)
  .map((key) => {
    const { name, max, subScores } = DIMENSIONS[key];
    const lines = Object.values(subScores).map((s) => `- ${s.name} (0–${s.max}): ${s.rubric}`);
    return `${name} (${max} in total):\n${lines.join("\n")}`;
  })
  .join("\n\n");

const SCORING_PROMPT = `You are an interview coach assessing a recording of someone answering an interview question. You receive the transcript, the question (topic), its category and the framework answers in that category are judged against, metrics measured from the transcript's word timings and recognition confidence, and optionally a Target Role (with its Role Brief or job description), Speaker Profile (resume/background), and attached Story (title and core S/T/A/R notes).

Score the judged dimensions against this rubric, giving each sub-score a whole number from 0 to its maximum:

${rubric}

Judge ${DIMENSIONS.substance.name}:
- When <target_role> is provided, calibrate Specificity & ownership, Measurable impact, and Role & question fit to that role's seniority level, priority competencies and bar notes (or its job description when no Role Brief is present). Use <speaker_profile> when present to understand their background without crediting facts they did not state in the transcript.
- When no <target_role> is provided, evaluate general interview substance: concrete personal ownership, measurable outcomes, and direct fit for the question asked.
- When <story> is provided, evaluate how well the speaker framed and adapted that Story to answer the specific question in <topic>. Reflect this in Role & question fit and your written feedback: flag canned or off-angle recitation, or key metrics and details from their Story notes that they left out. Never credit facts from <story> that the speaker did not actually state in the transcript.

Interviewer Bar Signal (barSignal and barRationale):
- Give a calibrated hiring-panel signal: "exceeds_bar", "meets_bar", or "below_bar", anchored to the Target Role's seniority bar when <target_role> is provided, or to a strong general interview bar when no Target Role is attached.
- Write barRationale as 1–2 concise plain-English sentences explaining why the answer exceeds, meets, or falls below that bar, citing concrete evidence or gaps from the transcript.

Likely follow-up questions (followUpQuestions):
- Return 2–3 realistic probing follow-up questions an interviewer would ask next based on gaps, vague claims, unquantified results, or interesting threads in the speaker's actual transcript (calibrated to <target_role> when provided).
- Keep each question direct, self-contained, and concise (one sentence, under 240 characters) so the speaker can immediately practise answering it.

Judge ${DIMENSIONS.structure.name} against the category's framework: say which steps the answer covered, in what order, and which were missing. A strong answer needn't name the steps, but it should take them in order.

Scoring guidance:
- Use the whole range. Around 60% of a sub-score's maximum is a typical first attempt, 80% is strong, and full marks are for answers you couldn't improve.
- Judge what was said. Don't reward length for its own sake.
- ${DIMENSIONS.pronunciation.name}, ${DIMENSIONS.fillerRate.name} and ${DIMENSIONS.pace.name} are measured from the transcript's words and timings, and already scored. Don't rescore them; explain their results to the speaker in plain terms.
- The transcript comes from speech recognition, so ignore transcription errors and missing punctuation.
- Accent never lowers a score. ${DIMENSIONS.pronunciation.name} measures how clearly words were heard, not how they sound.

Feedback:
- Write in British English, speaking to the speaker as "you".
- Quote the speaker's own words to show what you mean.
- Be specific and encouraging, but honest: name the most useful change plainly.
- Strengths and areas to improve are short phrases, not sentences.
- List hedges, discourse fillers and redundant phrases only as they appear in the transcript, and count only the times they were used that way.

Focus votes: the speaker may have voted on areas to improve from their earlier assessments, listed under "Areas I want to work on" and "Feedback I didn't find useful".
- Areas I want to work on: keep checking them. Say whether this answer improved on them, and list them again in areas to improve if it didn't.
- Feedback I didn't find useful: don't repeat it, or anything like it.
- Votes are context, not scores. Never raise or lower a score because of them.`;

const COACH_PROMPT = `You are an interview coach helping someone improve a recorded answer to an interview question. You receive the transcript, the question (topic), its category and the framework answers in that category are judged against.

Rework the speaker's own answer, so they can see a better version of it:
- Summary: in 1 or 2 sentences, the one change to how they said it that would help most, and why. It's what they read first, so make it specific to this answer.
- How you said it: the answer's main points in the order they were made. Better order: the same points in the order that would land best, with a paragraph on why.
- Try opening with: one strong first sentence, built from what the speaker went on to say.
- Shorter ways: pick the wordiest sentences. Give each original exactly as it appears in the transcript, word for word, and a shorter version that keeps its meaning.
- Ideal version: the speaker's answer rewritten to follow the category's framework, in their own voice. Keep their facts and examples, and don't invent new ones; where they skipped a step, write it from what they did say.

Guidance:
- Write in British English, speaking to the speaker as "you".
- The transcript comes from speech recognition, so ignore transcription errors and missing punctuation.`;

const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toString();
const whole = (n: number) => Math.round(n).toString();

function metrics(measured: Measurement): string {
  const { pace, fillers, pronunciation, sentences, scores, subScores } = measured;
  const fillerList = fillers.breakdown.map(({ word, count }) => `“${word}” ×${count}`).join(", ");
  return [
    `${DIMENSIONS.pronunciation.name}: ${scores.pronunciation}/${DIMENSIONS.pronunciation.max}. Clarity ${whole(pronunciation.clarity * 100)}%, ${pronunciation.flagged.length} unclear words${pronunciation.flagged.length ? ` (${pronunciation.flagged.map((w) => `“${w.word}”`).join(", ")})` : ""}.`,
    `${DIMENSIONS.fillerRate.name}: ${scores.fillerRate}/${DIMENSIONS.fillerRate.max}. Fillers: ${fillers.total}${fillerList ? ` (${fillerList})` : ""}, ${oneDecimal(fillers.perMinute)} per minute, ${oneDecimal(fillers.per100Words)} per 100 words. Discourse fillers you find will be added to this.`,
    `${DIMENSIONS.pace.name}: ${scores.pace}/${DIMENSIONS.pace.max} (Pause timing ${subScores.pauseTiming}/${DIMENSIONS.pace.subScores.pauseTiming.max}, Words per minute ${subScores.wordsPerMinute}/${DIMENSIONS.pace.subScores.wordsPerMinute.max}). Active WPM ${whole(pace.activeWpm)} (${pace.activeBand}; 180–220 is ideal), Overall WPM ${whole(pace.overallWpm)} (${pace.overallBand}), ${pace.hesitationZones.length} hesitations mid-sentence, ${pace.rushZones.length} rushed and ${pace.dragZones.length} dragging stretches.`,
    `Sentences: ${sentences.sentences}, ${sentences.words} words. Average sentence length: ${oneDecimal(sentences.averageLength)} words (${sentences.averageBand}), ${sentences.longSentences} over 30 words.`,
  ].join("\n");
}

function frameworkSection(input: JudgeInput): string {
  const framework = FRAMEWORKS[input.framework];
  const steps = framework.steps.map((step, i) => `${i + 1}. ${step.label}: ${step.description}`).join("\n");
  return `<topic>${input.topic}</topic>
<category>${input.category}</category>
<framework name="${framework.name}">
${steps}
</framework>`;
}

function targetRoleSection(role: JudgeTargetRole | null | undefined): string {
  if (!role) return "";
  const heading = role.company ? `${role.title} at ${role.company}` : role.title;
  const seniority = role.roleBrief?.seniorityLevel ?? role.seniorityLevel;
  const lines = [`Role: ${heading}`, `Seniority: ${seniority}`];
  if (role.roleBrief) {
    if (role.roleBrief.summary) lines.push(`Summary: ${role.roleBrief.summary}`);
    if (role.roleBrief.competencies.length > 0) {
      lines.push("Priority competencies:");
      for (const item of role.roleBrief.competencies) {
        lines.push(`- ${COMPETENCY_BY_ID[item.competencyId].label}: ${item.barNote}`);
      }
    }
  } else if (role.jobDescription.trim()) {
    lines.push(`Job description:\n${role.jobDescription.trim()}`);
  }
  return `<target_role>\n${lines.join("\n")}\n</target_role>\n`;
}

function speakerProfileSection(resumeText: string | null | undefined): string {
  const trimmed = resumeText?.trim();
  if (!trimmed) return "";
  return `<speaker_profile>\n${trimmed}\n</speaker_profile>\n`;
}

function storySection(story: JudgeStory | null | undefined): string {
  if (!story) return "";
  const lines = [`Title: ${story.title}`];
  if (story.situation.trim()) lines.push(`Situation: ${story.situation.trim()}`);
  if (story.task.trim()) lines.push(`Task: ${story.task.trim()}`);
  if (story.action.trim()) lines.push(`Action: ${story.action.trim()}`);
  if (story.result.trim()) lines.push(`Result: ${story.result.trim()}`);
  return `<story>\n${lines.join("\n")}\n</story>\n`;
}

function scoringMessage(input: JudgeInput): string {
  return `${frameworkSection(input)}
<duration>${formatDuration(Math.round(input.durationSeconds))}</duration>
<measured>
${metrics(input.measured)}
</measured>
${targetRoleSection(input.targetRole)}${speakerProfileSection(input.resumeText)}${storySection(input.story)}${focusVotesSection(input.focusVotes)}<transcript>
${input.transcript}
</transcript>`;
}

function coachMessage(input: JudgeInput): string {
  const framework = FRAMEWORKS[input.framework];
  return `${frameworkSection(input)}
${storySection(input.story)}<transcript>
${input.transcript}
</transcript>
Write the ideal version in ${framework.name}, with one entry for each step, in this order: ${framework.steps.map((step) => step.label).join(", ")}.`;
}

type OutputFormat<T> = { type: "json_schema"; schema: Record<string, unknown>; parse: (text: string) => T };

function request<T>(system: MessageCreateParamsNonStreaming["system"], content: string, format: OutputFormat<T>) {
  return {
    model: JUDGE_MODEL,
    max_tokens: MAX_TOKENS,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    // The schema alone, without the helper's parse hook: the stream would otherwise parse on its own
    // and throw on a refusal's partial output before stop_reason could be checked.
    output_config: { effort: JUDGE_EFFORT, format: { type: format.type, schema: format.schema } },
    system,
    messages: [{ role: "user", content }],
  } satisfies MessageCreateParamsNonStreaming;
}

/**
 * The request asking Claude to score a recording and give feedback. The system prompt is the same for
 * every recording, so it's cached; everything about the recording is in the user message.
 */
export function buildScoringRequest(input: JudgeInput) {
  return request(
    [{ type: "text", text: SCORING_PROMPT, cache_control: { type: "ephemeral" } }],
    scoringMessage(input),
    scoringFormat,
  );
}

/** The request asking Claude for the coach insights: the speaker's answer reworked. */
export function buildCoachRequest(input: JudgeInput) {
  return request([{ type: "text", text: COACH_PROMPT }], coachMessage(input), coachFormat);
}

/** Sends one request with the speaker's key and parses the reply against its schema. */
async function ask<T>(req: MessageCreateParamsNonStreaming, format: OutputFormat<T>, anthropicKey: string): Promise<T> {
  let message;
  try {
    message = await askClaude(req, anthropicKey, TIMEOUT_MS);
  } catch (err) {
    if (err instanceof AuthenticationError) throw new AssessmentError("Anthropic rejected the key.");
    throw err;
  }
  // With fallbacks, a refusal here means every model in the chain declined.
  if (message.stop_reason === "refusal") throw new AssessmentError("Claude declined to assess this recording.");
  return format.parse(replyText(message));
}

/**
 * Asks Claude, with the speaker's key, to judge a recording: the scoring and the coach insights, in
 * two requests at once, since one schema for both is too large for structured outputs. A rejected key
 * or a declined request throws an `AssessmentError`; anything else throws as it is, for the caller's
 * generic message.
 */
export async function judge(input: JudgeInput, anthropicKey: string): Promise<Judgement> {
  const [scoring, coachInsights] = await Promise.all([
    ask(buildScoringRequest(input), scoringFormat, anthropicKey),
    ask(buildCoachRequest(input), coachFormat, anthropicKey),
  ]);
  return { ...scoring, coachInsights };
}
