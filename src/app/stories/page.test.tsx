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
import { renderServerComponent } from "@/test/dom";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import StoriesPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

function renderStoriesPage(searchParams: Record<string, string | string[] | undefined> = {}) {
  return renderServerComponent(
    StoriesPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
  );
}

describe("StoriesPage", () => {
  it("shows an empty state with a link to add the first story", async () => {
    const view = await renderStoriesPage();

    expect(view.getByRole("heading", { level: 1, name: "Story Bank" })).toBeTruthy();
    expect(view.getAllByRole("link").some((a) => a.getAttribute("href") === "/stories/new")).toBe(true);
    expect(view.getByText(/No stories yet/)).toBeTruthy();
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

    const view = await renderStoriesPage();

    const storyLinks = view.getAllByRole("link", { name: /Cutting checkout latency in half/ });
    expect(storyLinks.length).toBeGreaterThanOrEqual(1);
    expect(storyLinks.every((link) => link.getAttribute("href") === `/stories/${story.id}`)).toBe(true);
    expect(view.getAllByText("Interview-ready").length).toBeGreaterThanOrEqual(1);
    expect(view.getAllByText("Ownership & Accountability").length).toBeGreaterThanOrEqual(1);
    expect(view.getAllByText("User & Business Impact").length).toBeGreaterThanOrEqual(1);
    expect(view.queryByText(/Other speaker/)).toBeNull();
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

    const view = await renderStoriesPage({ role: role.id });

    expect(view.getByRole("heading", { name: "Competency Coverage Matrix" })).toBeTruthy();
    expect(view.getByText("Owns multi-quarter cross-team delivery.")).toBeTruthy();
    expect(view.getByText("Resolves principal-level architecture trade-offs.")).toBeTruthy();
    expect(view.getAllByText("Leading the billing rewrite").length).toBeGreaterThanOrEqual(1);
    expect(view.getByText(/2 takes/)).toBeTruthy();
    expect(view.getByText(/Best 835\/1000/)).toBeTruthy();
    expect(view.getByText(/Gap · 0 stories/)).toBeTruthy();
    expect(view.getAllByRole("link").some((a) => a.getAttribute("href") === "/stories/new?competency=conflict")).toBe(
      true,
    );
    expect(view.getAllByRole("link").some((a) => a.getAttribute("href") === `/practice?role=${role.id}`)).toBe(true);
    expect(view.queryByText(/Secret Director/)).toBeNull();

    // Passing another user's role ID does not leak their Role Brief.
    const isolatedView = await renderStoriesPage({ role: otherRole.id });
    expect(isolatedView.queryByText(/Other user secret bar note/)).toBeNull();
    expect(isolatedView.queryByText(/Secret Director/)).toBeNull();
  });
});
