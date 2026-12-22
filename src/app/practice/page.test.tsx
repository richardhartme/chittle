import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import {
  createCategory,
  createCustomTopic,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  resetDb,
} from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import PracticePage from "./page";

let user: User;
let categoryId: string;

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
  const category = await createCategory("behavioural", "Behavioural", "star");
  categoryId = category.id;
});

function renderPractice(searchParams: Record<string, string> = {}) {
  return renderServerComponent(
    PracticePage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
  );
}

describe("PracticePage (/practice)", () => {
  it("renders owned Stories and Target Roles and preselects owned topic, story, and role query parameters", async () => {
    const ownTopic = await createCustomTopic(user.id, categoryId, "How did you resolve a cross-team outage?");
    const ownStory = await createStory(user.id, { title: "Payments failover incident" });
    const ownRole = await createTargetRole(user.id, { title: "Staff Engineer", company: "Stripe" });

    const view = await renderPractice({
      topic: ownTopic.id,
      story: ownStory.id,
      role: ownRole.id,
    });

    expect(view.getByRole("heading", { level: 1, name: "Practise" })).toBeTruthy();
    expect(view.getByText("How did you resolve a cross-team outage?")).toBeTruthy();

    const storySelect = view.getByLabelText(/story/i) as HTMLSelectElement;
    expect(storySelect.value).toBe(ownStory.id);

    const roleSelect = view.getByLabelText(/target role/i) as HTMLSelectElement;
    expect(roleSelect.value).toBe(ownRole.id);
  });

  it("ignores another speaker's Custom topic, Story, and Target Role passed in query parameters", async () => {
    const other = await createUser("other@example.com");
    await createTopic(categoryId, "Shared behavioural question");
    const otherTopic = await createCustomTopic(other.id, categoryId, "Other speaker confidential custom question");
    const otherStory = await createStory(other.id, { title: "Other speaker confidential story" });
    const otherRole = await createTargetRole(other.id, { title: "Confidential Principal", company: "SecretCo" });

    const view = await renderPractice({
      topic: otherTopic.id,
      story: otherStory.id,
      role: otherRole.id,
    });

    expect(view.queryByText(/Other speaker confidential custom question/)).toBeNull();
    expect(view.queryByText(/Other speaker confidential story/)).toBeNull();
    expect(view.queryByText(/Confidential Principal/)).toBeNull();
    expect(view.queryByText(/SecretCo/)).toBeNull();
  });

  it("passes parsed interviewer query parameter into SetupForm", async () => {
    const enabledView = await renderPractice({ interviewer: "1" });
    expect((enabledView.getByRole("checkbox", { name: "Virtual Interviewer" }) as HTMLInputElement).checked).toBe(true);

    const disabledView = await renderPractice({ interviewer: "0" });
    expect((disabledView.getByRole("checkbox", { name: "Virtual Interviewer" }) as HTMLInputElement).checked).toBe(
      false,
    );
  });
});
