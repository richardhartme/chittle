import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createTargetRole, createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { saveTestKeys } from "@/test/keys";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/app/roles/actions", () => ({
  saveProfileAction: vi.fn(),
  createTargetRoleAction: vi.fn(),
  updateTargetRoleAction: vi.fn(),
  updateRoleBriefAction: vi.fn(),
  reextractRoleBriefAction: vi.fn(),
  deleteTargetRoleAction: vi.fn(),
}));

import RolesPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

describe("RolesPage", () => {
  it("shows provider-neutral no-key guidance when neither Anthropic nor OpenAI is saved", async () => {
    await createTargetRole(user.id, { title: "Staff Engineer", roleBrief: null });

    const view = await renderServerComponent(<RolesPage />);

    expect(view.getByText(/Anthropic or OpenAI key/i)).toBeTruthy();
    expect(view.getByRole("button", { name: "Save Target Role" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Extract Role Brief" })).toBeNull();
  });

  it("enables extraction and re-extraction controls when only an OpenAI key is saved", async () => {
    await saveTestKeys(user.id, { openai: "sk-proj-1111" });
    await createTargetRole(user.id, { title: "Staff Engineer", roleBrief: null });

    const view = await renderServerComponent(<RolesPage />);

    expect(view.getByRole("button", { name: /save & extract role brief/i })).toBeTruthy();
    expect(view.getByRole("button", { name: "Extract Role Brief" })).toBeTruthy();
  });
});
