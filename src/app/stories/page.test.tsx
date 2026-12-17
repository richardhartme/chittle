import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createStory, createUser, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import StoriesPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

async function renderStoriesPage(): Promise<string> {
  const { prelude } = await prerender(StoriesPage());
  return new Response(prelude).text();
}

describe("StoriesPage", () => {
  it("shows an empty state with a link to add the first story", async () => {
    const html = await renderStoriesPage();

    expect(html).toContain("Story Bank");
    expect(html).toContain("/stories/new");
    expect(html).toContain("No stories yet");
  });

  it("lists only the signed-in speaker's stories with title, competency tags, and readiness status", async () => {
    const other = await createUser("other@example.com");
    await createStory(other.id, {
      title: "Other speaker's secret story",
      competencies: ["conflict"],
      readiness: "ready",
    });

    const story = await createStory(user.id, {
      title: "Cutting checkout latency in half",
      competencies: ["ownership", "impact"],
      readiness: "ready",
    });

    const html = await renderStoriesPage();

    expect(html).toContain(`/stories/${story.id}`);
    expect(html).toContain("Cutting checkout latency in half");
    expect(html).toContain("Interview-ready");
    expect(html).toContain("Ownership &amp; Accountability");
    expect(html).toContain("User &amp; Business Impact");
    expect(html).not.toContain("Other speaker");
  });
});
