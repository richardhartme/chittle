import { beforeEach, describe, expect, it, vi } from "vitest";

import { getCurrentUser } from "@/lib/auth/session";
import { createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { redirect, resetNextMocks } from "@/test/next";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);

import LoginPage from "./page";

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  vi.mocked(getCurrentUser).mockResolvedValue(null);
});

function renderLogin(searchParams: Record<string, string> = {}) {
  return renderServerComponent(LoginPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }));
}

describe("LoginPage (/login)", () => {
  it("redirects an already signed-in speaker to /", async () => {
    const user = await createUser();
    vi.mocked(getCurrentUser).mockResolvedValue(user);

    await renderLogin();

    expect(redirect).toHaveBeenCalledWith("/");
  });

  it("renders the sign-in form without an error banner by default", async () => {
    const view = await renderLogin();

    expect(redirect).not.toHaveBeenCalled();
    expect(view.getByRole("heading", { level: 1, name: "Sign in" })).toBeTruthy();
    expect(view.getByLabelText(/email/i)).toBeTruthy();
    expect(view.queryByText(/invalid or has expired/i)).toBeNull();
  });

  it("shows an error banner when redirected with ?error=invalid", async () => {
    const view = await renderLogin({ error: "invalid" });

    expect(view.getByText("That sign-in link is invalid or has expired. Request a new one below.")).toBeTruthy();
  });
});
