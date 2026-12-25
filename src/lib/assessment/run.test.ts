import Anthropic, { AuthenticationError, InternalServerError } from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import OpenAI, {
  AuthenticationError as OpenAIAuthError,
  InternalServerError as OpenAIInternalServerError,
} from "openai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { assessments, focusVotes, progressInsights, transcripts } from "@/db/schema";
import { claudeFails, claudeReplies, claudeRepliesInTurn, resetClaudeMock, stream } from "@/test/claude";
import {
  createAssessedRecording,
  createCategory,
  createRecording,
  createSpeakerProfile,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { DEFAULT_DEEPGRAM_WORDS, deepgramResponse, stubDeepgram, type DeepgramWord } from "@/test/deepgram";
import { judgementFixture } from "@/test/judgement";
import {
  openaiFails,
  openaiRefuses,
  openaiRepliesInTurn,
  resetOpenAIMock,
  stream as openaiStream,
} from "@/test/openai";
import { streamOf, withTempStorage } from "@/test/storage";

import { claimAssessment } from "./claim";
import { scoringSchema } from "./judgement";
import { runAssessment } from "./run";
import { SCORING_VERSION } from "./version";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

const temp = withTempStorage();
const keys = { deepgram: "dg-secret-key", llm: { provider: "anthropic" as const, key: "sk-secret-key" } };
const openaiKeys = { deepgram: "dg-secret-key", llm: { provider: "openai" as const, key: "sk-proj-secret-key" } };

let userId: string;
let topicId: string;
let recordingId: string;
let claim: Date;

beforeEach(async () => {
  await resetDb();
  resetClaudeMock();
  resetOpenAIMock();
  const user = await createUser();
  const category = await createCategory("interview", "Interview", "star");
  const topic = await createTopic(category.id, "Tell me about a project you are proud of.");
  const recording = await createRecording(user.id, topic.id, { mimeType: "audio/webm" });
  userId = user.id;
  topicId = topic.id;
  await temp.storage().put(recording.storageKey, streamOf("audio-bytes"));
  recordingId = recording.id;
  claim = (await claimAssessment(recordingId))!;
});

const deepgramReplies = stubDeepgram;

const success = (transcript = "Um, hello.", words: DeepgramWord[] = DEFAULT_DEEPGRAM_WORDS) =>
  deepgramResponse({ transcript, words });

const assessment = async () => (await db.select().from(assessments).where(eq(assessments.recordingId, recordingId)))[0];
const transcript = async () => (await db.select().from(transcripts).where(eq(transcripts.recordingId, recordingId)))[0];

describe("runAssessment", () => {
  it("sends the stored file to Deepgram's pre-recorded endpoint with the right parameters", async () => {
    const fetch = deepgramReplies(success());

    await runAssessment(recordingId, claim, keys);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    const sent = new URL(url);
    expect(sent.origin + sent.pathname).toBe("https://api.deepgram.com/v1/listen");
    expect(Object.fromEntries(sent.searchParams)).toEqual({
      model: "nova-3",
      language: "en",
      filler_words: "true",
      punctuate: "true",
    });
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Authorization")).toBe("Token dg-secret-key");
    expect(new Headers(init.headers).get("Content-Type")).toBe("audio/webm");
    expect(await new Response(init.body).text()).toBe("audio-bytes");
  });

  it("stores the transcript and marks the assessment done", async () => {
    deepgramReplies(success());

    await runAssessment(recordingId, claim, keys);

    expect(await transcript()).toMatchObject({ text: "Um, hello.", words: DEFAULT_DEEPGRAM_WORDS, audioSeconds: 1.25 });
    const row = await assessment();
    expect(row).toMatchObject({ status: "done", error: null });
    expect(row.completedAt).toBeInstanceOf(Date);
  });

  it("judges the recording with Claude, using the speaker's Anthropic key and the category's framework", async () => {
    deepgramReplies(success());

    await runAssessment(recordingId, claim, keys);

    expect(Anthropic).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-secret-key" }));
    // The scoring and the coach insights, asked for at once.
    expect(stream).toHaveBeenCalledTimes(2);
    const request = stream.mock.calls[0][0];
    expect(request).toMatchObject({
      model: "claude-opus-5-5",
      fallbacks: "default",
      betas: ["server-side-fallback-2026-07-01"],
      thinking: { type: "adaptive" },
      output_config: { effort: "high", format: { type: "json_schema" } },
    });
    const message = request.messages[0].content;
    expect(message).toContain("Tell me about a project you are proud of.");
    expect(message).toContain("STAR");
    expect(message).toContain("Um, hello.");
  });

  it("gives Claude the speaker's 20 most recent focus votes, newest first, and nobody else's", async () => {
    deepgramReplies(success());
    const earlier = await createRecording(userId, topicId);
    // 22 votes, a minute apart: "Area 21" is the newest, and "Area 0" and "Area 1" are too old to send.
    await db.insert(focusVotes).values(
      Array.from({ length: 22 }, (_, i) => ({
        userId,
        recordingId: earlier.id,
        area: `Area ${i}`,
        vote: i % 2 ? ("up" as const) : ("down" as const),
        createdAt: new Date(Date.UTC(2026, 10, 1, 9, i)),
      })),
    );
    const other = await createUser();
    await db.insert(focusVotes).values({
      userId: other.id,
      recordingId: (await createRecording(other.id, topicId)).id,
      area: "Someone else's area",
      vote: "up",
    });

    await runAssessment(recordingId, claim, keys);

    const message: string = stream.mock.calls[0][0].messages[0].content;
    /** The areas listed under a heading, in order. */
    const listed = (heading: string) => {
      const lines = message.split(`${heading}\n`)[1].split("\n");
      return lines
        .slice(
          0,
          lines.findIndex((line) => !line.startsWith("- ")),
        )
        .map((line) => line.slice(2));
    };
    expect(listed("Areas I want to work on:")).toEqual([21, 19, 17, 15, 13, 11, 9, 7, 5, 3].map((i) => `Area ${i}`));
    expect(listed("Feedback I didn't find useful:")).toEqual(
      [20, 18, 16, 14, 12, 10, 8, 6, 4, 2].map((i) => `Area ${i}`),
    );
    expect(message).not.toContain("Someone else's area");
  });

  it("stores a done assessment with every score, the total, the feedback and the coach insights, at the current scoring version", async () => {
    deepgramReplies(success());

    await runAssessment(recordingId, claim, keys);

    const row = await assessment();
    expect(row).toMatchObject({
      status: "done",
      error: null,
      scoringVersion: SCORING_VERSION,
      llmProvider: "anthropic",
      llmModel: "claude-opus-5-5",
      substanceScore: 120, // three sub-scores of 40
      structureScore: 200, // five sub-scores of 40
      concisenessScore: 120,
      confidenceScore: 80,
      pronunciationScore: 125, // "hello" heard clearly
      fillerRateScore: 0, // 1 filler in 2 words
      paceScore: 0, // too few words to have a pace
      totalScore: 645,
    });
    expect(row.result?.measured.fillers).toMatchObject({ total: 1, breakdown: [{ word: "um", count: 1 }] });
    expect(row.result?.judged).toMatchObject({
      barSignal: "meets_bar",
      barRationale: "Clear ownership and measurable outcome meet the expected interview bar.",
      followUpQuestions: [
        "What measurable outcome proved the migration succeeded?",
        "Which trade-offs did you reject when designing the rollout?",
      ],
      overview: "A clear answer that could open more strongly.",
      strengths: ["Clear example"],
      areasToImprove: ["Open with your point", "Cut the hedges"],
      dimensions: {
        substance: { summary: "Substance summary." },
        structure: { summary: "Structure summary." },
      },
      coachInsights: {
        summary: "Lead with your recommendation; you saved it for the end.",
        tryOpeningWith: "We should ship it now.",
        idealVersion: [{ step: "Point" }, { step: "Reason" }],
      },
    });
  });

  it("passes the attached Target Role Brief and Speaker Profile into Claude judging", async () => {
    deepgramReplies(success());
    const role = await createTargetRole(userId, {
      title: "Staff Platform Engineer",
      company: "Acme",
      seniorityLevel: "Staff",
      roleBrief: {
        seniorityLevel: "Staff",
        summary: "Leads cross-org reliability initiatives.",
        competencies: [{ competencyId: "ownership", barNote: "Drives ambiguous initiatives end to end." }],
      },
    });
    await createSpeakerProfile(userId, "Principal engineer who scaled payments to 50k RPS.");
    const roleRecording = await createRecording(userId, topicId, {
      mimeType: "audio/webm",
      targetRoleId: role.id,
    });
    await temp.storage().put(roleRecording.storageKey, streamOf("audio-bytes"));
    const roleClaim = (await claimAssessment(roleRecording.id))!;

    await runAssessment(roleRecording.id, roleClaim, keys);

    const scoringMessage: string = stream.mock.calls[0][0].messages[0].content;
    expect(scoringMessage).toContain("<target_role>");
    expect(scoringMessage).toContain("Staff Platform Engineer at Acme");
    expect(scoringMessage).toContain("Ownership & Accountability: Drives ambiguous initiatives end to end.");
    expect(scoringMessage).toContain("<speaker_profile>");
    expect(scoringMessage).toContain("Principal engineer who scaled payments to 50k RPS.");
  });

  it("evaluates general interview substance without target_role when no Target Role is attached", async () => {
    deepgramReplies(success());
    const other = await createUser();
    await createSpeakerProfile(other.id, "Someone else's secret resume.");

    await runAssessment(recordingId, claim, keys);

    const scoringMessage: string = stream.mock.calls[0][0].messages[0].content;
    expect(scoringMessage).not.toContain("<target_role>");
    expect(scoringMessage).not.toContain("Someone else's secret resume.");
  });

  it("passes the attached owned Story's title and S/T/A/R notes into Claude judging alongside the question", async () => {
    deepgramReplies(success());
    const story = await createStory(userId, {
      title: "Zero-downtime billing migration",
      situation: "Monolith billing dropped 2% of renewal jobs.",
      task: "Move billing to a dedicated service without pausing charges.",
      action: "Built shadow ledger and automated diffing across 3 sprints.",
      result: "Zero missed invoices and 95% fewer on-call pages.",
    });
    const storyRecording = await createRecording(userId, topicId, {
      mimeType: "audio/webm",
      storyId: story.id,
    });
    await temp.storage().put(storyRecording.storageKey, streamOf("audio-bytes"));
    const storyClaim = (await claimAssessment(storyRecording.id))!;

    await runAssessment(storyRecording.id, storyClaim, keys);

    const scoringMessage: string = stream.mock.calls[0][0].messages[0].content;
    const coachMessage: string = stream.mock.calls[1][0].messages[0].content;
    expect(scoringMessage).toContain("Tell me about a project you are proud of.");
    expect(scoringMessage).toContain("<story>");
    expect(scoringMessage).toContain("Title: Zero-downtime billing migration");
    expect(scoringMessage).toContain("Situation: Monolith billing dropped 2% of renewal jobs.");
    expect(scoringMessage).toContain("Task: Move billing to a dedicated service without pausing charges.");
    expect(scoringMessage).toContain("Action: Built shadow ledger and automated diffing across 3 sprints.");
    expect(scoringMessage).toContain("Result: Zero missed invoices and 95% fewer on-call pages.");
    expect(coachMessage).toContain("<story>");
    expect(coachMessage).toContain("Title: Zero-downtime billing migration");
  });

  it("does not pass a Story when unlinked or when storyId belongs to another user", async () => {
    deepgramReplies(success());
    const other = await createUser();
    const otherStory = await createStory(other.id, {
      title: "Other user's confidential story",
      result: "Confidential metric 42%.",
    });
    const crossUserRecording = await createRecording(userId, topicId, {
      mimeType: "audio/webm",
      storyId: otherStory.id,
    });
    await temp.storage().put(crossUserRecording.storageKey, streamOf("audio-bytes"));
    const crossClaim = (await claimAssessment(crossUserRecording.id))!;

    await runAssessment(crossUserRecording.id, crossClaim, keys);

    const scoringMessage: string = stream.mock.calls[0][0].messages[0].content;
    const coachMessage: string = stream.mock.calls[1][0].messages[0].content;
    expect(scoringMessage).not.toContain("<story>");
    expect(scoringMessage).not.toContain("Other user's confidential story");
    expect(scoringMessage).not.toContain("Confidential metric 42%");
    expect(coachMessage).not.toContain("<story>");
  });

  it("marks the assessment failed when Anthropic rejects the key", async () => {
    deepgramReplies(success());
    claudeFails(new AuthenticationError(401, { type: "error" }, "invalid x-api-key", new Headers()));

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({
      status: "failed",
      error: "Anthropic rejected the key.",
      totalScore: null,
    });
    expect(await transcript()).toBeDefined(); // kept, so Retry needn't transcribe again
  });

  it("marks the assessment failed when Anthropic declines to assess it", async () => {
    deepgramReplies(success());
    claudeReplies("", "refusal");

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({
      status: "failed",
      error: "Anthropic declined to assess this recording.",
    });
  });

  it("judges the recording and refreshes Progress insight with OpenAI, persisting provenance", async () => {
    deepgramReplies(success());
    await createAssessedRecording(userId, topicId, { createdAt: new Date(Date.UTC(2026, 10, 1)) });
    openaiRepliesInTurn(judgementFixture(), { insight: "Your Shape improved with OpenAI." });

    await runAssessment(recordingId, claim, openaiKeys);

    expect(OpenAI).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-proj-secret-key", maxRetries: 0 }));
    expect(Anthropic).not.toHaveBeenCalled();
    expect(openaiStream).toHaveBeenCalledTimes(3);
    expect(openaiStream.mock.calls[0][0]).toMatchObject({
      model: "gpt-5.4",
      reasoning: { effort: "high" },
    });

    const row = await assessment();
    expect(row).toMatchObject({
      status: "done",
      error: null,
      scoringVersion: SCORING_VERSION,
      llmProvider: "openai",
      llmModel: "gpt-5.4",
      totalScore: 645,
    });
    const [insightRow] = await db.select().from(progressInsights).where(eq(progressInsights.userId, userId));
    expect(insightRow?.text).toBe("Your Shape improved with OpenAI.");
  });

  it("maps OpenAI auth failures and refusals to provider-named AssessmentErrors and redacts OpenAI keys", async () => {
    deepgramReplies(success());
    openaiFails(new OpenAIAuthError(401, { error: "bad" }, "bad sk-proj-secret-key", new Headers()));

    await runAssessment(recordingId, claim, openaiKeys);

    expect(await assessment()).toMatchObject({
      status: "failed",
      error: "OpenAI rejected the key.",
      totalScore: null,
    });

    // Refusal
    const rec2 = await createRecording(userId, topicId, { mimeType: "audio/webm" });
    await temp.storage().put(rec2.storageKey, streamOf("audio-bytes"));
    const claim2 = (await claimAssessment(rec2.id))!;
    deepgramReplies(success());
    openaiRefuses("Declined");

    await runAssessment(rec2.id, claim2, openaiKeys);

    const [row2] = await db.select().from(assessments).where(eq(assessments.recordingId, rec2.id));
    expect(row2).toMatchObject({ status: "failed", error: "OpenAI declined to assess this recording." });

    // Unexpected error redacts key
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const rec3 = await createRecording(userId, topicId, { mimeType: "audio/webm" });
    await temp.storage().put(rec3.storageKey, streamOf("audio-bytes"));
    const claim3 = (await claimAssessment(rec3.id))!;
    deepgramReplies(success());
    openaiFails(new OpenAIInternalServerError(500, undefined, `boom ${openaiKeys.llm.key}`, new Headers()));

    await runAssessment(rec3.id, claim3, openaiKeys);

    const [row3] = await db.select().from(assessments).where(eq(assessments.recordingId, rec3.id));
    expect(row3.error).not.toContain(openaiKeys.llm.key);
    expect(JSON.stringify(log.mock.calls)).not.toContain(openaiKeys.llm.key);
    log.mockRestore();
  });

  it.each([
    ["Claude errors", () => claudeFails(new InternalServerError(500, { type: "error" }, "overloaded", new Headers()))],
    ["Claude's reply is cut off", () => claudeReplies('{"structure":', "max_tokens")],
    ["Claude's reply doesn't match the schema", () => claudeReplies({ overview: "Only this." })],
  ])("marks the assessment failed with a generic message when %s", async (_, arrange) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    deepgramReplies(success());
    arrange();

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({
      status: "failed",
      error: "Something went wrong while assessing this recording. Try again.",
    });
    log.mockRestore();
  });

  it("marks the assessment failed when only the coach insights fail", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    deepgramReplies(success());
    claudeRepliesInTurn(
      scoringSchema.parse(judgementFixture()),
      new InternalServerError(500, { type: "error" }, "overloaded", new Headers()),
    );

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({ status: "failed", totalScore: null });
    log.mockRestore();
  });

  it("measures an already-stored transcript", async () => {
    const words = [{ word: "hello", punctuated_word: "Hello.", start: 0, end: 0.5, confidence: 0.5 }];
    await db.insert(transcripts).values({ recordingId, text: "Hello.", words, audioSeconds: 1 });
    deepgramReplies(success());

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({
      status: "done",
      scoringVersion: SCORING_VERSION,
      pronunciationScore: 0,
    });
  });

  it("falls back to the plain word when Deepgram leaves out the punctuated one", async () => {
    deepgramReplies(success("hello", [{ word: "hello", start: 0, end: 0.5, confidence: 0.9 }]));

    await runAssessment(recordingId, claim, keys);

    expect((await transcript()).words).toEqual([
      { word: "hello", punctuated_word: "hello", start: 0, end: 0.5, confidence: 0.9 },
    ]);
  });

  it("doesn't call Deepgram again when the recording already has a transcript", async () => {
    await db.insert(transcripts).values({ recordingId, text: "Already here.", words: [], audioSeconds: 3 });
    const fetch = deepgramReplies(success());

    await runAssessment(recordingId, claim, keys);

    expect(fetch).not.toHaveBeenCalled();
    expect((await transcript()).text).toBe("Already here.");
    expect((await assessment()).status).toBe("done");
  });

  it.each([
    [401, "Deepgram rejected the key."],
    [402, "Your Deepgram account is out of credit."],
    [400, "Deepgram couldn't read the recording's audio."],
    [429, "Deepgram is busy. Try again in a minute."],
    [500, "Deepgram couldn't transcribe the recording. Try again."],
  ])("marks the assessment failed when Deepgram answers %i", async (status, message) => {
    deepgramReplies({ err_code: "X", err_msg: "nope" }, status);

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({ status: "failed", error: message });
    expect(await transcript()).toBeUndefined();
  });

  it("marks the assessment failed when no speech was detected", async () => {
    deepgramReplies(success("", []));

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({ status: "failed", error: "Deepgram heard no speech in the recording." });
    expect(await transcript()).toBeUndefined();
  });

  it("marks the assessment failed when Deepgram can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    await runAssessment(recordingId, claim, keys);

    expect(await assessment()).toMatchObject({ status: "failed", error: "Couldn't reach Deepgram. Try again." });
  });

  it("marks the assessment failed when the recording's file is missing", async () => {
    const fetch = deepgramReplies(success());
    await temp.storage().deletePrefix(userId);

    await runAssessment(recordingId, claim, keys);

    expect(fetch).not.toHaveBeenCalled();
    expect(await assessment()).toMatchObject({ status: "failed", error: "The recording's file is missing." });
  });

  it("never puts a key in the stored error or the logs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error(`boom ${keys.deepgram}`)));

    await runAssessment(recordingId, claim, keys);

    expect((await assessment()).error).not.toContain(keys.deepgram);
    expect(JSON.stringify(log.mock.calls)).not.toContain(keys.deepgram);
    log.mockRestore();
  });

  it("never puts the Anthropic key in the stored error or the logs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    deepgramReplies(success());
    claudeFails(new Error(`boom ${keys.llm.key}`));

    await runAssessment(recordingId, claim, keys);

    expect((await assessment()).error).not.toContain(keys.llm.key);
    expect(JSON.stringify(log.mock.calls)).not.toContain(keys.llm.key);
    log.mockRestore();
  });

  it("leaves a newer claim alone when an older run finishes after Retry took over", async () => {
    deepgramReplies(success());
    await db
      .update(assessments)
      .set({ startedAt: sql`now() - interval '6 minutes'` })
      .where(eq(assessments.recordingId, recordingId));
    const stale = (await assessment()).startedAt;
    const retry = await claimAssessment(recordingId);
    expect(retry).not.toBeNull();

    await runAssessment(recordingId, stale, keys);

    expect(await assessment()).toMatchObject({ status: "pending", startedAt: retry });
  });

  describe("progress insight", () => {
    const insight = async () =>
      (await db.select().from(progressInsights).where(eq(progressInsights.userId, userId)))[0];
    const insightRequests = () =>
      stream.mock.calls
        .map(([request]) => request)
        .filter((request) => "insight" in (request.output_config.format.schema.properties ?? {}));

    it("is refreshed with Claude, using the speaker's key, once the speaker has two assessments", async () => {
      deepgramReplies(success());
      await createAssessedRecording(userId, topicId, { createdAt: new Date(Date.UTC(2026, 10, 1)) });
      claudeRepliesInTurn(judgementFixture(), { insight: "Your Structure is up 50 points on last time." });

      await runAssessment(recordingId, claim, keys);

      expect((await assessment()).status).toBe("done");
      expect(stream).toHaveBeenCalledTimes(3);
      expect(Anthropic).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: "sk-secret-key" }));
      const [request] = insightRequests();
      expect(request.model).toBe("claude-opus-5-5");
      // Both assessments: the earlier one, and the one just finished with its total of 645.
      expect(request.messages[0].content).toMatch(/1\. 1 Nov 2026.*650\/1000[\s\S]*2\. .*645\/1000/);
      expect(await insight()).toMatchObject({ text: "Your Structure is up 50 points on last time." });
    });

    it("is asked for once, without the SDK's automatic retries, so a failure isn't billed to the speaker again", async () => {
      deepgramReplies(success());
      await createAssessedRecording(userId, topicId);
      claudeRepliesInTurn(judgementFixture(), { insight: "An insight." });

      await runAssessment(recordingId, claim, keys);

      expect(insightRequests()).toHaveLength(1);
      expect(Anthropic).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: "sk-secret-key", maxRetries: 0 }));
    });

    it("replaces the speaker's previous insight", async () => {
      deepgramReplies(success());
      await createAssessedRecording(userId, topicId);
      const old = new Date(Date.UTC(2026, 10, 1));
      await db.insert(progressInsights).values({ userId, text: "An old insight.", generatedAt: old });
      claudeRepliesInTurn(judgementFixture(), { insight: "A fresh insight." });

      await runAssessment(recordingId, claim, keys);

      const row = await insight();
      expect(row.text).toBe("A fresh insight.");
      expect(row.generatedAt.getTime()).toBeGreaterThan(old.getTime());
    });

    it("isn't asked for when this is the speaker's first assessment", async () => {
      deepgramReplies(success());

      await runAssessment(recordingId, claim, keys);

      expect(stream).toHaveBeenCalledTimes(2);
      expect(insightRequests()).toEqual([]);
      expect(await insight()).toBeUndefined();
    });

    it("isn't asked for when the assessment fails", async () => {
      deepgramReplies(success());
      await createAssessedRecording(userId, topicId);
      claudeFails(new AuthenticationError(401, { type: "error" }, "invalid x-api-key", new Headers()));

      await runAssessment(recordingId, claim, keys);

      expect(insightRequests()).toEqual([]);
    });

    it.each([
      ["Claude errors", new InternalServerError(500, { type: "error" }, `overloaded ${keys.llm.key}`, new Headers())],
      ["Claude's reply doesn't match the schema", { notAnInsight: true }],
    ])(
      "leaves the assessment done and the previous insight in place when %s, and logs it without the key",
      async (_, reply) => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        deepgramReplies(success());
        await createAssessedRecording(userId, topicId);
        const old = new Date(Date.UTC(2026, 10, 1));
        await db.insert(progressInsights).values({ userId, text: "An old insight.", generatedAt: old });
        claudeRepliesInTurn(judgementFixture(), reply);

        await runAssessment(recordingId, claim, keys);

        expect(await assessment()).toMatchObject({ status: "done", error: null, totalScore: 645 });
        expect(await insight()).toMatchObject({ text: "An old insight.", generatedAt: old });
        expect(log).toHaveBeenCalled();
        expect(JSON.stringify(log.mock.calls)).not.toContain(keys.llm.key);
        log.mockRestore();
      },
    );
  });
});
