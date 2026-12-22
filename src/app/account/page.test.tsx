import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireUser } from "@/lib/auth/session";
import { createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/app/account/actions", () => ({
  deleteAccount: vi.fn(),
  removeProviderKey: vi.fn(),
  saveProviderKey: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import AccountPage from "./page";

beforeEach(async () => {
  await resetDb();
  const user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

describe("AccountPage", () => {
  it("explains provider keys and account deletion using interview domain terminology", async () => {
    const view = await renderServerComponent(
      <AccountPage params={Promise.resolve({})} searchParams={Promise.resolve({})} />,
    );

    expect(view.getByText(/interview recordings/)).toBeTruthy();
    expect(view.getByText(/Role Briefs/)).toBeTruthy();
    expect(view.getByText(/Target Roles/)).toBeTruthy();
    expect(view.getByText(/Story Bank/)).toBeTruthy();
  });
});
