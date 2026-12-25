import { beforeEach, describe, expect, it, vi } from "vitest";

import { transcripts, type User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import {
  createAssessedRecording,
  createCategory,
  createRecording,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { wordsOf } from "@/test/judgement";
import { saveTestKeys } from "@/test/keys";
import { notFound, resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);

import RecordingPage from "./page";

let user: User;
let topicId: string;

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
  const category = await createCategory("behavioural", "Behavioural", "star");
  const topic = await createTopic(category.id, "Tell me about a time you led a difficult migration.");
  topicId = topic.id;
});

function renderRecording(id: string) {
  return renderServerComponent(RecordingPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
}

describe("RecordingPage (/library/[id])", () => {
  describe("Assessment states", () => {
    it("renders 'Not assessed' with an Assess button when keys are saved, or an Account link without keys", async () => {
      const recording = await createRecording(user.id, topicId);

      const withoutKeys = await renderRecording(recording.id);
      expect(
        withoutKeys.getByRole("heading", { level: 1, name: "Tell me about a time you led a difficult migration." }),
      ).toBeTruthy();
      expect(withoutKeys.getByText("Not assessed")).toBeTruthy();
      expect(
        withoutKeys.getByRole("link", { name: "Add your provider keys to get feedback" }).getAttribute("href"),
      ).toBe("/account");
      expect(withoutKeys.queryByRole("button", { name: "Assess" })).toBeNull();

      await saveTestKeys(user.id);
      const withKeys = await renderRecording(recording.id);
      expect(withKeys.getByRole("button", { name: "Assess" })).toBeTruthy();
    });

    it("renders the pending state when an Assessment is running", async () => {
      const recording = await createAssessedRecording(user.id, topicId, { status: "pending" });

      const view = await renderRecording(recording.id);
      expect(view.getByText("Analysing…")).toBeTruthy();
      expect(view.queryByRole("button", { name: "Re-assess" })).toBeNull();
    });

    it("renders the failure message with Retry when keys exist", async () => {
      await saveTestKeys(user.id);
      const recording = await createAssessedRecording(user.id, topicId, {
        status: "failed",
        error: "Deepgram rejected the key.",
      });

      const view = await renderRecording(recording.id);
      expect(view.getByText("Deepgram rejected the key.")).toBeTruthy();
      expect(view.getByRole("button", { name: "Retry" })).toBeTruthy();
    });

    it("renders the complete Assessment results, Bar signal, Coach insights, Follow-up questions, and Transcript when done", async () => {
      await saveTestKeys(user.id);
      const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Monzo" });
      const story = await createStory(user.id, { title: "Zero-downtime ledger cutover" });
      const transcriptText = "We shipped the ledger cutover with zero downtime and cut error rates by half.";
      const recording = await createAssessedRecording(user.id, topicId, {
        targetRoleId: role.id,
        storyId: story.id,
        totalScore: 720,
        transcript: transcriptText,
      });
      await db.insert(transcripts).values({
        recordingId: recording.id,
        text: transcriptText,
        words: wordsOf(transcriptText),
        audioSeconds: 60,
      });

      const view = await renderRecording(recording.id);

      expect(view.getByText("Staff Engineer · Monzo")).toBeTruthy();
      expect(view.getByText("Meets bar")).toBeTruthy();
      expect(view.getByText("720")).toBeTruthy();
      expect(view.getByText("A clear answer that could open more strongly.")).toBeTruthy();
      expect(view.getByText("Open with your point")).toBeTruthy();
      expect(view.getByText("What measurable outcome proved the migration succeeded?")).toBeTruthy();
      expect(view.getByRole("heading", { name: "Transcript" })).toBeTruthy();
      expect(view.getByText(transcriptText)).toBeTruthy();
      expect(view.getByRole("link", { name: /Zero-downtime ledger cutover/i }).getAttribute("href")).toBe(
        `/stories/${story.id}`,
      );
      expect(view.getByRole("button", { name: "Re-assess" })).toBeTruthy();
      // Legacy rows with null llmProvider omit the provenance label cleanly.
      expect(view.queryByText(/Assessed with /)).toBeNull();
    });

    it("renders a subtle provenance label when llmProvider and llmModel are stored", async () => {
      await saveTestKeys(user.id, { deepgram: "dg-test-key", openai: "sk-proj-test" });
      const recording = await createAssessedRecording(user.id, topicId, {
        totalScore: 760,
        llmProvider: "openai",
        llmModel: "gpt-5.4",
      });

      const view = await renderRecording(recording.id);
      expect(view.getByText("Assessed with OpenAI · gpt-5.4")).toBeTruthy();
    });
  });

  describe("Previous attempt comparison", () => {
    it("compares a Retake against the speaker's Previous attempt on the same Topic", async () => {
      const earlier = await createAssessedRecording(user.id, topicId, {
        createdAt: new Date("2026-01-01T10:00:00Z"),
        totalScore: 600,
      });
      const retake = await createAssessedRecording(user.id, topicId, {
        createdAt: new Date("2026-01-02T10:00:00Z"),
        totalScore: 725,
      });

      const view = await renderRecording(retake.id);

      expect(view.getByText(/\+125/)).toBeTruthy();
      const prevLink = view.getByRole("link", { name: /previous attempt/i });
      expect(prevLink.getAttribute("href")).toBe(`/library/${earlier.id}`);
    });
  });

  describe("cross-user ownership isolation", () => {
    it("calls notFound for another speaker's Recording or an invalid UUID", async () => {
      const other = await createUser("other@example.com");
      const otherRecording = await createAssessedRecording(other.id, topicId, { totalScore: 810 });

      const view = await renderRecording(otherRecording.id);
      expect(notFound).toHaveBeenCalledTimes(1);
      expect(view.queryByText("810")).toBeNull();

      await renderRecording("not-a-uuid");
      expect(notFound).toHaveBeenCalledTimes(2);
    });

    it("never leaks another speaker's Story or Target Role even if referenced on the Recording", async () => {
      const other = await createUser("other@example.com");
      const otherStory = await createStory(other.id, { title: "Other Speaker Secret Story" });
      const otherRole = await createTargetRole(other.id, { title: "Secret VP Role", company: "HiddenCorp" });
      const recording = await createAssessedRecording(user.id, topicId, {
        storyId: otherStory.id,
        targetRoleId: otherRole.id,
      });

      const view = await renderRecording(recording.id);

      expect(view.queryByText(/Other Speaker Secret Story/)).toBeNull();
      expect(view.queryByText(/Secret VP Role/)).toBeNull();
      expect(view.queryByText(/HiddenCorp/)).toBeNull();
    });
  });
});
