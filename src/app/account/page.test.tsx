import { beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createUser, resetDb } from "@/test/db";
import { renderServerComponent } from "@/test/dom";
import { saveTestKeys } from "@/test/keys";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/app/account/actions", () => ({
  deleteAccount: vi.fn(),
  removeProviderKey: vi.fn(),
  saveProviderKey: vi.fn(),
  setActiveLlmProvider: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import AccountPage from "./page";

let user: User;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

describe("AccountPage", () => {
  it("renders Transcription and AI provider sub-sections with console links and domain copy", async () => {
    const view = await renderServerComponent(
      <AccountPage params={Promise.resolve({})} searchParams={Promise.resolve({})} />,
    );

    expect(view.getByRole("heading", { level: 3, name: "Transcription" })).toBeTruthy();
    expect(view.getByRole("heading", { level: 3, name: "AI provider" })).toBeTruthy();
    expect(view.getByRole("link", { name: /Deepgram console/i }).getAttribute("href")).toBe(
      "https://console.deepgram.com/",
    );
    expect(view.getByRole("link", { name: /Anthropic/i }).getAttribute("href")).toBe(
      "https://platform.claude.com/settings/keys",
    );
    expect(view.getByRole("link", { name: /OpenAI/i }).getAttribute("href")).toBe(
      "https://platform.openai.com/api-keys",
    );
    expect(view.getByText(/interview recordings/)).toBeTruthy();
    expect(view.getByText(/Role Briefs/)).toBeTruthy();
    expect(view.getByText(/Target Roles/)).toBeTruthy();
    expect(view.getByText(/Story Bank/)).toBeTruthy();
    expect(view.queryByText("Active")).toBeNull();
    expect(view.queryByRole("button", { name: "Use as active" })).toBeNull();
  });

  it("shows the Active badge on the active LLM provider, and shows the switcher only when both LLM keys are saved", async () => {
    await saveTestKeys(user.id, { openai: "sk-proj-1111" });
    const oneKeyView = await renderServerComponent(
      <AccountPage params={Promise.resolve({})} searchParams={Promise.resolve({})} />,
    );
    expect(oneKeyView.getByText("Active")).toBeTruthy();
    expect(oneKeyView.queryByRole("button", { name: "Use as active" })).toBeNull();

    await saveTestKeys(user.id, { anthropic: "sk-ant-2222", openai: "sk-proj-1111" }, "openai");
    const twoKeysView = await renderServerComponent(
      <AccountPage params={Promise.resolve({})} searchParams={Promise.resolve({})} />,
    );
    expect(twoKeysView.getByText("Active")).toBeTruthy();
    expect(twoKeysView.getAllByRole("button", { name: "Use as active" })).toHaveLength(1);
  });
});
