import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createStory, createUser, resetDb } from "@/test/db";

const { notFound } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("../actions", () => ({
  createStoryAction: vi.fn(),
  updateStoryAction: vi.fn(),
  deleteStoryAction: vi.fn(),
}));

import StoryDetailPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  notFound.mockClear();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

async function renderDetail(id: string): Promise<string> {
  const { prelude } = await prerender(
    StoryDetailPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }),
    { onError: () => {} },
  );
  return new Response(prelude).text();
}

describe("StoryDetailPage", () => {
  it("renders the speaker's story with its STAR notes, readiness, and delete control", async () => {
    const story = await createStory(user.id, {
      title: "Turning around a missed launch",
      situation: "Launch slipped two sprints",
      task: "Recover the schedule",
      action: "Cut scope to core value",
      result: "Shipped within one week",
      competencies: ["execution"],
      readiness: "practising",
    });

    const html = await renderDetail(story.id);

    expect(html).toContain("Turning around a missed launch");
    expect(html).toContain("Practising");
    expect(html).toContain("Launch slipped two sprints");
    expect(html).toContain("Save changes");
    expect(html).toContain("Delete story");
  });

  it("calls notFound when another speaker tries to view the story or the ID is invalid", async () => {
    const other = await createUser("other@example.com");
    const otherStory = await createStory(other.id, { title: "Secret" });

    const crossUserHtml = await renderDetail(otherStory.id);
    expect(notFound).toHaveBeenCalledTimes(1);
    expect(crossUserHtml).not.toContain("Secret");

    await renderDetail("not-a-uuid");
    expect(notFound).toHaveBeenCalledTimes(2);
  });
});
