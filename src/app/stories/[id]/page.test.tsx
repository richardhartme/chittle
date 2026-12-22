import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { findOrCreateRehearsalTopic } from "@/lib/stories";
import { createAssessedRecording, createCategory, createStory, createTopic, createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { notFound, resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import StoryDetailPage from "./page";

let user: User;

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

function renderStoryDetail(id: string) {
  return renderServerComponent(StoryDetailPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
}

describe("StoryDetailPage", () => {
  it("renders the speaker's story with its STAR notes, readiness, rehearsal actions, empty take history, and delete control", async () => {
    const story = await createStory(user.id, {
      title: "Turning around a missed launch",
      situation: "Launch slipped two sprints",
      task: "Recover the schedule",
      action: "Cut scope to core value",
      result: "Shipped within one week",
      competencies: ["execution"],
      readiness: "practising",
    });

    const view = await renderStoryDetail(story.id);

    expect(view.getByRole("heading", { level: 1, name: "Turning around a missed launch" })).toBeTruthy();
    expect(view.getAllByText("Practising").length).toBeGreaterThanOrEqual(1);
    expect(view.getByDisplayValue("Launch slipped two sprints")).toBeTruthy();
    expect(view.getByRole("button", { name: "Save changes" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Delete story" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Rehearse this story" })).toBeTruthy();
    expect(view.getAllByRole("link").some((a) => a.getAttribute("href") === `/practice?story=${story.id}`)).toBe(true);
    expect(view.getByText(/No takes yet/)).toBeTruthy();
  });

  it("lists linked takes labelled by question angle and Free rehearsal with best score and scores over time", async () => {
    const behavioural = await createCategory("behavioural", "Behavioural", "star");
    const walkthrough = await createCategory(
      "project-walkthrough",
      "Project / Technical Walkthrough",
      "context_tradeoffs_outcome",
    );
    const story = await createStory(user.id, {
      title: "Zero-downtime billing migration",
      readiness: "ready",
    });

    const rehearsalTopic = (await findOrCreateRehearsalTopic(user.id, story))!;
    const angleTopic = await createTopic(walkthrough.id, "Describe an architectural trade-off you weighed.");
    const unrelatedTopic = await createTopic(behavioural.id, "Unrelated question");

    const take1 = await createAssessedRecording(user.id, rehearsalTopic.id, {
      storyId: story.id,
      createdAt: new Date("2026-01-01T10:00:00Z"),
      totalScore: 690,
    });
    const take2 = await createAssessedRecording(user.id, angleTopic.id, {
      storyId: story.id,
      createdAt: new Date("2026-01-02T10:00:00Z"),
      totalScore: 820,
    });
    await createAssessedRecording(user.id, unrelatedTopic.id, { totalScore: 999 });

    const view = await renderStoryDetail(story.id);

    const links = view.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toContain(`/library/${take1.id}`);
    expect(links).toContain(`/library/${take2.id}`);
    expect(view.getAllByText("Free rehearsal").length).toBeGreaterThanOrEqual(1);
    expect(view.getByText("Describe an architectural trade-off you weighed.")).toBeTruthy();
    expect(view.getAllByText(/820\/1000/).length).toBeGreaterThanOrEqual(1);
    expect(view.getByText(/690\/1000/)).toBeTruthy();
    expect(view.getByText(/Best score/)).toBeTruthy();
    expect(view.queryByText("Unrelated question")).toBeNull();
  });

  it("calls notFound when another speaker tries to view the story or the ID is invalid", async () => {
    const other = await createUser("other@example.com");
    const story = await createStory(other.id, { title: "Private story" });

    const view = await renderStoryDetail(story.id);
    expect(notFound).toHaveBeenCalledTimes(1);
    expect(view.queryByText("Private story")).toBeNull();

    await renderStoryDetail("not-a-uuid");
    expect(notFound).toHaveBeenCalledTimes(2);
  });
});
