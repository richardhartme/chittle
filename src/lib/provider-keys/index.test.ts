import { randomBytes } from "node:crypto";

import Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { providerKeys } from "@/db/schema";
import { resetRateLimits } from "@/lib/rate-limit";
import { resetClaudeMock } from "@/test/claude";
import { createUser, db, resetDb } from "@/test/db";
import { TEST_ENCRYPTION_KEY } from "@/test/keys";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));

import {
  getProviderKey,
  getProviderKeyHints,
  getProviderKeys,
  hasProviderKeys,
  removeProviderKey,
  saveProviderKey,
} from ".";

beforeEach(async () => {
  await resetDb();
  resetClaudeMock();
  resetRateLimits();
  vi.stubEnv("ENCRYPTION_KEY", TEST_ENCRYPTION_KEY);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
});

afterEach(() => vi.restoreAllMocks());

describe("hasProviderKeys", () => {
  it("is true only once both keys are saved", async () => {
    const { id } = await createUser();
    expect(await hasProviderKeys(id)).toBe(false);

    await saveProviderKey(id, "deepgram", "dg-key-1111");
    expect(await hasProviderKeys(id)).toBe(false);

    await saveProviderKey(id, "anthropic", "sk-key-2222");
    expect(await hasProviderKeys(id)).toBe(true);

    await removeProviderKey(id, "anthropic");
    expect(await hasProviderKeys(id)).toBe(false);
  });
});

describe("saveProviderKey", () => {
  it("trims surrounding whitespace, rejects empty or whitespace-containing keys, and masks short key hints", async () => {
    const user = await createUser();
    const fetchMock = vi.mocked(fetch);

    expect(await saveProviderKey(user.id, "deepgram", "   ")).toEqual({ error: "Paste a key to save." });
    expect(await saveProviderKey(user.id, "deepgram", "dg key with spaces")).toEqual({
      error: "Provider keys can't contain spaces or line breaks.",
    });
    expect(await saveProviderKey(user.id, "anthropic", "sk-ant\nline2")).toEqual({
      error: "Provider keys can't contain spaces or line breaks.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(Anthropic).not.toHaveBeenCalled();

    expect(await saveProviderKey(user.id, "deepgram", "  dg-short  ")).toEqual({ saved: true });
    expect(await saveProviderKey(user.id, "anthropic", "  sk-1234  ")).toEqual({ saved: true });
    expect(await getProviderKeys(user.id)).toEqual({ deepgram: "dg-short", anthropic: "sk-1234" });
    expect(await getProviderKeyHints(user.id)).toEqual({ deepgram: "hort", anthropic: "••••" });
  });

  it("cancels unread Deepgram response bodies and checks Anthropic keys with maxRetries: 0", async () => {
    const user = await createUser();
    const cancels: ReturnType<typeof vi.fn>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => {
        const cancel = vi.fn().mockResolvedValue(undefined);
        cancels.push(cancel);
        const res = new Response("{}", { status: cancels.length === 1 ? 200 : cancels.length === 2 ? 401 : 500 });
        Object.defineProperty(res, "body", { value: { cancel } });
        return res;
      }),
    );

    expect(await saveProviderKey(user.id, "deepgram", "dg-valid-1234")).toEqual({ saved: true });
    expect(await saveProviderKey(user.id, "deepgram", "dg-wrong-1234")).toEqual({
      error: "The provider rejected that key.",
    });
    expect(await saveProviderKey(user.id, "deepgram", "dg-down-1234")).toEqual({
      error: "Couldn't check the key. Try again.",
    });
    expect(cancels).toHaveLength(3);
    for (const cancel of cancels) expect(cancel).toHaveBeenCalledTimes(1);

    expect(await saveProviderKey(user.id, "anthropic", "sk-ant-valid-1234")).toEqual({ saved: true });
    expect(Anthropic).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-ant-valid-1234", maxRetries: 0 }));
  });
});

describe("getProviderKey, getProviderKeys, and getProviderKeyHints", () => {
  it("return the speaker's own keys, decrypted, and only their last four characters as hints", async () => {
    const me = await createUser();
    const other = await createUser();
    await saveProviderKey(me.id, "deepgram", "dg-mine-1111");
    await saveProviderKey(me.id, "anthropic", "sk-mine-2222");
    await saveProviderKey(other.id, "deepgram", "dg-other-3333");

    expect(await getProviderKey(me.id, "anthropic")).toEqual({ status: "ok", key: "sk-mine-2222" });
    expect(await getProviderKey(other.id, "anthropic")).toEqual({ status: "missing" });
    expect(await getProviderKeys(me.id)).toEqual({ deepgram: "dg-mine-1111", anthropic: "sk-mine-2222" });
    expect(await getProviderKeyHints(me.id)).toEqual({ deepgram: "1111", anthropic: "2222" });
    expect(await getProviderKeys(other.id)).toEqual({ deepgram: "dg-other-3333" });
  });

  it("isolates single-provider decryption so a corrupt Deepgram key does not affect Anthropic", async () => {
    const user = await createUser();
    await saveProviderKey(user.id, "deepgram", "dg-mine-1111");
    await saveProviderKey(user.id, "anthropic", "sk-mine-2222");
    await db
      .update(providerKeys)
      .set({ encryptedKey: "corrupt-ciphertext" })
      .where(and(eq(providerKeys.userId, user.id), eq(providerKeys.provider, "deepgram")));

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await getProviderKey(user.id, "anthropic")).toEqual({ status: "ok", key: "sk-mine-2222" });
    expect(consoleError).not.toHaveBeenCalled();

    expect(await getProviderKey(user.id, "deepgram")).toEqual({ status: "unreadable" });
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(String(consoleError.mock.calls[0])).not.toContain("corrupt-ciphertext");

    // Rotating ENCRYPTION_KEY marks the stored Anthropic key as unreadable without throwing.
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(await getProviderKey(user.id, "anthropic")).toEqual({ status: "unreadable" });
    expect(await getProviderKeys(user.id)).toEqual({});
  });
});
