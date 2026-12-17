import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import {
  createAssessedRecording,
  createCategory,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  resetDb,
} from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import StoriesPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

async function renderStoriesPage(searchParams: Record<string, string | string[] | undefined> = {}): Promise<string> {
  const { prelude } = await prerender(
    StoriesPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
  );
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

  it("renders the Competency Coverage Matrix filtered by a Target Role query param with bar notes and gap actions", async () => {
    const other = await createUser("other@example.com");
    const otherRole = await createTargetRole(other.id, {
      title: "Secret Director",
      roleBrief: {
        seniorityLevel: "Director",
        competencies: [{ competencyId: "leadership", barNote: "Other user secret bar note" }],
      },
    });

    const role = await createTargetRole(user.id, {
      title: "Staff Engineer",
      company: "Acme",
      seniorityLevel: "Staff",
      roleBrief: {
        seniorityLevel: "Staff",
        competencies: [
          { competencyId: "ownership", barNote: "Owns multi-quarter cross-team delivery." },
          { competencyId: "conflict", barNote: "Resolves principal-level architecture trade-offs." },
        ],
      },
    });

    const billingStory = await createStory(user.id, {
      title: "Leading the billing rewrite",
      competencies: ["ownership"],
      readiness: "ready",
    });

    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about an ambitious technical migration.");
    await createAssessedRecording(user.id, topic.id, { storyId: billingStory.id, totalScore: 760 });
    await createAssessedRecording(user.id, topic.id, { storyId: billingStory.id, totalScore: 835 });

    const html = await renderStoriesPage({ role: role.id });

    expect(html).toContain("Competency Coverage Matrix");
    expect(html).toContain("Owns multi-quarter cross-team delivery.");
    expect(html).toContain("Resolves principal-level architecture trade-offs.");
    expect(html).toContain("Leading the billing rewrite");
    expect(html).toContain("2 takes");
    expect(html).toContain("Best 835/1000");
    expect(html).toContain("Gap");
    expect(html).toContain("/stories/new?competency=conflict");
    expect(html).toContain(`/practice?role=${role.id}`);
    expect(html).not.toContain("Secret Director");

    // Passing another user's role ID does not leak their Role Brief.
    const isolatedHtml = await renderStoriesPage({ role: otherRole.id });
    expect(isolatedHtml).not.toContain("Other user secret bar note");
    expect(isolatedHtml).not.toContain("Secret Director");
  });
});
