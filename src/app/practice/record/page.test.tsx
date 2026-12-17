import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createCategory, createStory, createTopic, createUser, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  useRouter: () => ({ push: vi.fn() }),
}));

import RecordPage from "./page";

let user: User;
let topicId: string;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
  const category = await createCategory("behavioural", "Behavioural", "star");
  const topic = await createTopic(category.id, "Tell me about a time you led a difficult migration.");
  topicId = topic.id;
});

async function renderRecordPage(searchParams: Record<string, string>): Promise<string> {
  const { prelude } = await prerender(
    RecordPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
    { onError: () => {} },
  );
  return new Response(prelude).text();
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

    const html = await renderRecordPage({ topic: topicId, story: story.id });

    expect(html).toContain("Story cue card");
    expect(html).toContain("Zero-downtime billing migration");
    expect(html).toContain("Monolith billing dropped 2% of renewal jobs.");
    expect(html).toContain("Migrate without pausing customer charges.");
    expect(html).toContain("Ran dual-writes with automated parity checks.");
    expect(html).toContain("Cut billing incidents by 95%.");
    expect(html).toContain("Hide notes");
  });

  it("renders no cue card panel when no story is attached", async () => {
    const html = await renderRecordPage({ topic: topicId });

    expect(html).toContain("Tell me about a time you led a difficult migration.");
    expect(html).not.toContain("Story cue card");
    expect(html).not.toContain("Hide notes");
  });

  it("treats another user's story ID as not found and renders no cue card", async () => {
    const other = await createUser("other@example.com");
    const otherStory = await createStory(other.id, {
      title: "Confidential leadership story",
      situation: "Private situation bullet.",
      result: "Secret revenue impact.",
    });

    const html = await renderRecordPage({ topic: topicId, story: otherStory.id });

    expect(html).toContain("Tell me about a time you led a difficult migration.");
    expect(html).not.toContain("Story cue card");
    expect(html).not.toContain("Confidential leadership story");
    expect(html).not.toContain("Private situation bullet.");
    expect(html).not.toContain("Secret revenue impact.");
  });
});
