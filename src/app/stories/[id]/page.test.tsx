import { notFound } from "next/navigation";
import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { findOrCreateRehearsalTopic } from "@/lib/stories";
import { createAssessedRecording, createCategory, createStory, createTopic, createUser, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import StoryDetailPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  vi.mocked(notFound).mockClear();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

async function renderStoryDetail(id: string): Promise<string> {
  const { prelude } = await prerender(
    StoryDetailPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }),
    { onError: () => {} },
  );
  return new Response(prelude).text();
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

    const html = await renderStoryDetail(story.id);

    expect(html).toContain("Turning around a missed launch");
    expect(html).toContain("Practising");
    expect(html).toContain("Launch slipped two sprints");
    expect(html).toContain("Save changes");
    expect(html).toContain("Delete story");
    expect(html).toContain("Rehearse this story");
    expect(html).toContain(`/practice?story=${story.id}`);
    expect(html).toContain("No takes yet");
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

    const html = await renderStoryDetail(story.id);

    expect(html).toContain(`/library/${take1.id}`);
    expect(html).toContain(`/library/${take2.id}`);
    expect(html).toContain("Free rehearsal");
    expect(html).toContain("Describe an architectural trade-off you weighed.");
    expect(html).toContain("820/1000");
    expect(html).toContain("690/1000");
    expect(html).toContain("Best score");
    expect(html).toContain("690");
    expect(html).toContain("820");
    expect(html).not.toContain("Unrelated question");
  });

  it("calls notFound when another speaker tries to view the story or the ID is invalid", async () => {
    const other = await createUser("other@example.com");
    const story = await createStory(other.id, { title: "Private story" });

    const html = await renderStoryDetail(story.id);
    expect(notFound).toHaveBeenCalledTimes(1);
    expect(html).not.toContain("Private story");

    await renderStoryDetail("not-a-uuid");
    expect(notFound).toHaveBeenCalledTimes(2);
  });
});
