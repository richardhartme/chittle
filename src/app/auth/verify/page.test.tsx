import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "@/test/dom";
import { resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);

import VerifyPage from "./page";

beforeEach(async () => {
  await resetNextMocks();
});

function renderVerify(searchParams: Record<string, string | string[]> = {}) {
  return renderServerComponent(
    VerifyPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }),
  );
}

describe("VerifyPage (/auth/verify)", () => {
  it("shows a missing-link notice and link back to /login when token is absent", async () => {
    const view = await renderVerify();

    expect(view.getByRole("heading", { level: 1, name: "Sign-in link missing" })).toBeTruthy();
    expect(view.getByRole("link", { name: "Request a new link" }).getAttribute("href")).toBe("/login");
    expect(view.queryByRole("button", { name: "Sign in to Chittle" })).toBeNull();
  });

  it("renders a confirmation form with the hidden token when token is present", async () => {
    const view = await renderVerify({ token: "magic-token-123" });

    expect(view.getByRole("heading", { level: 1, name: "Finish signing in" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Sign in to Chittle" })).toBeTruthy();
    const hidden = view.document.querySelector('input[type="hidden"][name="token"]') as HTMLInputElement | null;
    expect(hidden?.value).toBe("magic-token-123");
  });
});
