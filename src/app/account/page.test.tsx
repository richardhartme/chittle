import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireUser } from "@/lib/auth/session";
import { createUser, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/app/actions", () => ({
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
    const { prelude } = await prerender(
      <AccountPage params={Promise.resolve({})} searchParams={Promise.resolve({})} />,
    );
    const html = await new Response(prelude).text();

    expect(html).toContain("interview recordings");
    expect(html).toContain("Role Briefs");
    expect(html).toContain("Target Roles");
    expect(html).toContain("Story Bank");
  });
});
