import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireUser } from "@/lib/auth/session";
import { createUser, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import LibraryPage from "./page";

beforeEach(async () => {
  await resetDb();
  const user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

describe("LibraryPage", () => {
  it("shows an interview-focused empty state when the speaker has no recordings", async () => {
    const { prelude } = await prerender(<LibraryPage />);
    const html = await new Response(prelude).text();

    expect(html).toContain("No interview recordings yet.");
    expect(html).toContain("Practise your first question.");
  });
});
