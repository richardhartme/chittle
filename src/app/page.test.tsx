import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { createAssessedRecording, createCategory, createRecording, createTopic, createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: vi.fn() }));

import Home from "./page";

let user: User;
let topicId: string;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  topicId = (await createTopic((await createCategory()).id)).id;
  vi.mocked(getCurrentUser).mockResolvedValue(user);
});

/** The signed-in home page rendered into a DOM tree, with everything it suspends on resolved. */
async function dashboard(searchParams: Record<string, string> = {}) {
  return renderServerComponent(
    await Home({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
  );
}

describe("the dashboard", () => {
  it("shows the coach's insight card, saying insights come later, when nothing is assessed yet", async () => {
    await createRecording(user.id, topicId);

    const view = await dashboard();

    expect(view.getByText(/Deepgram key plus an Anthropic or OpenAI key/)).toBeTruthy();
    expect(view.getByText("Coach's insight")).toBeTruthy();
    expect(view.getByText("Your coach's insight appears after two assessed practices.")).toBeTruthy();
  });

  it("leaves the coach's insight card out before the first recording and uses interview-focused copy", async () => {
    const view = await dashboard();

    expect(view.getByText("Interview progress")).toBeTruthy();
    expect(view.getByText(/Record your first interview answer/)).toBeTruthy();
    expect(view.queryByText("Coach's insight")).toBeNull();
  });

  it("includes Substance & Role Fit in the dashboard dimension filter and supports filtering by it", async () => {
    await createAssessedRecording(user.id, topicId);

    const view = await dashboard({ dimension: "substance" });

    const filterLink = view.getByRole("link", { name: "Substance & Role Fit" });
    expect(filterLink.getAttribute("href")).toBe("/?dimension=substance");
    expect(filterLink.getAttribute("aria-current")).toBe("true");
    expect(view.getByLabelText(/substance & role fit 120 out of 200/i)).toBeTruthy();
  });
});
