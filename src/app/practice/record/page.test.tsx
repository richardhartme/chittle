import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createCategory, createStory, createTopic, createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import RecordPage from "./page";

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

function renderRecordPage(searchParams: Record<string, string>) {
  return renderServerComponent(
    RecordPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
  );
}

describe("RecordPage", () => {
  it("renders a collapsible cue card with the owned Story's S/T/A/R bullets when story is attached", async () => {
    const story = await createStory(user.id, {
      title: "Zero-downtime billing migration",
      situation: "Monolith billing dropped 2% of renewal jobs.",
      task: "Migrate without pausing customer charges.",
      action: "Ran dual-writes with automated parity checks.",
      result: "Cut billing incidents by 95%.",
    });

    const view = await renderRecordPage({ topic: topicId, story: story.id });

    expect(view.getByRole("region", { name: "Story cue card" })).toBeTruthy();
    expect(view.getByText("Zero-downtime billing migration")).toBeTruthy();
    expect(view.getByText("Monolith billing dropped 2% of renewal jobs.")).toBeTruthy();
    expect(view.getByText("Migrate without pausing customer charges.")).toBeTruthy();
    expect(view.getByText("Ran dual-writes with automated parity checks.")).toBeTruthy();
    expect(view.getByText("Cut billing incidents by 95%.")).toBeTruthy();
    expect(view.getByRole("button", { name: "Hide notes" })).toBeTruthy();
  });

  it("renders no cue card panel when no story is attached", async () => {
    const view = await renderRecordPage({ topic: topicId });

    expect(view.getByText("Tell me about a time you led a difficult migration.")).toBeTruthy();
    expect(view.queryByRole("region", { name: "Story cue card" })).toBeNull();
    expect(view.queryByRole("button", { name: "Hide notes" })).toBeNull();
  });

  it("treats another user's story ID as not found and renders no cue card", async () => {
    const other = await createUser("other@example.com");
    const otherStory = await createStory(other.id, {
      title: "Confidential leadership story",
      situation: "Private situation bullet.",
      result: "Secret revenue impact.",
    });

    const view = await renderRecordPage({ topic: topicId, story: otherStory.id });

    expect(view.getByText("Tell me about a time you led a difficult migration.")).toBeTruthy();
    expect(view.queryByRole("region", { name: "Story cue card" })).toBeNull();
    expect(view.queryByText("Confidential leadership story")).toBeNull();
    expect(view.queryByText("Private situation bullet.")).toBeNull();
    expect(view.queryByText("Secret revenue impact.")).toBeNull();
  });

  it("forwards parsed interviewer query parameter to RecordSession's Change setup link", async () => {
    const enabledView = await renderRecordPage({ topic: topicId, interviewer: "1" });
    expect(enabledView.getByRole("link", { name: "Change setup" }).getAttribute("href")).toBe(
      `/practice?topic=${topicId}&speak=120&mode=video&interviewer=1`,
    );

    const disabledView = await renderRecordPage({ topic: topicId, interviewer: "0" });
    expect(disabledView.getByRole("link", { name: "Change setup" }).getAttribute("href")).toBe(
      `/practice?topic=${topicId}&speak=120&mode=video&interviewer=0`,
    );
  });
});
