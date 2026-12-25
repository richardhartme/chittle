import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import Anthropic from "@anthropic-ai/sdk";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import OpenAI, { APIError as OpenAIAPIError } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { providerKeys, users } from "@/db/schema";
import { resetRateLimits } from "@/lib/rate-limit";
import { resetClaudeMock } from "@/test/claude";
import { createUser, db, resetDb } from "@/test/db";
import { TEST_ENCRYPTION_KEY } from "@/test/keys";
import { listModels as listOpenAIModels, resetOpenAIMock } from "@/test/openai";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

import {
  getActiveLlmProvider,
  getActiveLlmProviderKey,
  getProviderKey,
  getProviderKeyHints,
  getProviderKeys,
  hasLlmKey,
  hasLlmProviderKey,
  hasProviderKeys,
  isLlmProvider,
  llmProviders,
  providerDetails,
  removeProviderKey,
  saveProviderKey,
  setActiveLlmProvider,
} from ".";

beforeEach(async () => {
  await resetDb();
  resetClaudeMock();
  resetOpenAIMock();
  resetRateLimits();
  vi.stubEnv("ENCRYPTION_KEY", TEST_ENCRYPTION_KEY);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
});

afterEach(() => vi.restoreAllMocks());

describe("hasProviderKeys", () => {
  it("is true for Deepgram + Anthropic or Deepgram + OpenAI, and false for Deepgram only or LLM only", async () => {
    const { id } = await createUser();
    expect(await hasProviderKeys(id)).toBe(false);
    expect(await hasLlmKey(id)).toBe(false);

    await saveProviderKey(id, "deepgram", "dg-key-1111");
    expect(await hasProviderKeys(id)).toBe(false);
    expect(await hasLlmKey(id)).toBe(false);

    await saveProviderKey(id, "anthropic", "sk-key-2222");
    expect(await hasProviderKeys(id)).toBe(true);
    expect(await hasLlmKey(id)).toBe(true);

    await removeProviderKey(id, "anthropic");
    expect(await hasProviderKeys(id)).toBe(false);
    expect(await hasLlmKey(id)).toBe(false);

    await saveProviderKey(id, "openai", "sk-openai-3333");
    expect(await hasProviderKeys(id)).toBe(true);
    expect(await hasLlmKey(id)).toBe(true);

    await removeProviderKey(id, "deepgram");
    expect(await hasProviderKeys(id)).toBe(false);
    expect(await hasLlmKey(id)).toBe(true);
    expect(hasLlmProviderKey({ deepgram: "1111" })).toBe(false);
    expect(hasLlmProviderKey({ openai: "3333" })).toBe(true);
  });
});

describe("OpenAI provider key validation", () => {
  it("checks OpenAI keys via models.list with maxRetries: 0, returning rejected on 401/403 and unavailable otherwise", async () => {
    const user = await createUser();
    expect(providerDetails.openai).toEqual({
      label: "OpenAI",
      keysUrl: "https://platform.openai.com/api-keys",
    });
    expect(llmProviders).toEqual(["anthropic", "openai"]);
    expect(isLlmProvider("openai")).toBe(true);
    expect(isLlmProvider("anthropic")).toBe(true);
    expect(isLlmProvider("deepgram")).toBe(false);

    expect(await saveProviderKey(user.id, "openai", "sk-proj-valid-1234")).toEqual({ saved: true });
    expect(OpenAI).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-proj-valid-1234", maxRetries: 0 }));
    expect(listOpenAIModels).toHaveBeenCalledTimes(1);

    listOpenAIModels.mockRejectedValueOnce(new OpenAIAPIError(401, {}, "Invalid API key", new Headers()));
    expect(await saveProviderKey(user.id, "openai", "sk-proj-bad-401")).toEqual({
      error: "The provider rejected that key.",
    });

    listOpenAIModels.mockRejectedValueOnce(new OpenAIAPIError(403, {}, "Forbidden", new Headers()));
    expect(await saveProviderKey(user.id, "openai", "sk-proj-bad-403")).toEqual({
      error: "The provider rejected that key.",
    });

    listOpenAIModels.mockRejectedValueOnce(new OpenAIAPIError(500, {}, "Server error", new Headers()));
    expect(await saveProviderKey(user.id, "openai", "sk-proj-err-500")).toEqual({
      error: "Couldn't check the key. Try again.",
    });

    listOpenAIModels.mockRejectedValueOnce(new Error("network timeout"));
    expect(await saveProviderKey(user.id, "openai", "sk-proj-timeout")).toEqual({
      error: "Couldn't check the key. Try again.",
    });
  });
});

describe("active LLM provider management", () => {
  it("auto-selects the first saved LLM key and preserves the active provider when saving a second LLM key", async () => {
    const user = await createUser();
    expect(await getActiveLlmProvider(user.id)).toBeNull();

    await saveProviderKey(user.id, "deepgram", "dg-key-1111");
    expect(await getActiveLlmProvider(user.id)).toBeNull();

    await saveProviderKey(user.id, "openai", "sk-openai-1111");
    expect(await getActiveLlmProvider(user.id)).toBe("openai");

    await saveProviderKey(user.id, "anthropic", "sk-ant-2222");
    expect(await getActiveLlmProvider(user.id)).toBe("openai");
  });

  it("switches active provider only when a key is saved for the target provider", async () => {
    const user = await createUser();
    await saveProviderKey(user.id, "anthropic", "sk-ant-1111");

    expect(await setActiveLlmProvider(user.id, "openai")).toEqual({
      error: "Save an OpenAI key before making it active.",
    });
    expect(await getActiveLlmProvider(user.id)).toBe("anthropic");

    await saveProviderKey(user.id, "openai", "sk-openai-2222");
    expect(await setActiveLlmProvider(user.id, "openai")).toEqual({ saved: true });
    expect(await getActiveLlmProvider(user.id)).toBe("openai");

    expect(await setActiveLlmProvider(user.id, "anthropic")).toEqual({ saved: true });
    expect(await getActiveLlmProvider(user.id)).toBe("anthropic");
  });

  it("auto-switches to the remaining LLM key when removing the active key, or clears to null when none remain", async () => {
    const user = await createUser();
    await saveProviderKey(user.id, "anthropic", "sk-ant-1111");
    await saveProviderKey(user.id, "openai", "sk-openai-2222");
    expect(await getActiveLlmProvider(user.id)).toBe("anthropic");

    // Removing the inactive key leaves the active provider unchanged.
    await removeProviderKey(user.id, "openai");
    expect(await getActiveLlmProvider(user.id)).toBe("anthropic");

    // Re-add OpenAI, then remove the active Anthropic key -> auto-switches to OpenAI.
    await saveProviderKey(user.id, "openai", "sk-openai-2222");
    await removeProviderKey(user.id, "anthropic");
    expect(await getActiveLlmProvider(user.id)).toBe("openai");

    // Removing the last LLM key clears active provider to null.
    await removeProviderKey(user.id, "openai");
    expect(await getActiveLlmProvider(user.id)).toBeNull();
    const [row] = await db.select({ llmProvider: users.llmProvider }).from(users).where(eq(users.id, user.id));
    expect(row.llmProvider).toBeNull();
  });

  it("decrypts only the active LLM provider key and handles desynced users.llmProvider defensively", async () => {
    const user = await createUser();
    expect(await getActiveLlmProviderKey(user.id)).toEqual({ status: "missing" });

    await saveProviderKey(user.id, "anthropic", "sk-ant-1111");
    await saveProviderKey(user.id, "openai", "sk-openai-2222");
    await setActiveLlmProvider(user.id, "openai");

    // Corrupt the inactive Anthropic ciphertext — reading the active OpenAI key must NOT touch it.
    await db
      .update(providerKeys)
      .set({ encryptedKey: "corrupt-anthropic-ciphertext" })
      .where(and(eq(providerKeys.userId, user.id), eq(providerKeys.provider, "anthropic")));

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getActiveLlmProviderKey(user.id)).toEqual({
      status: "ok",
      provider: "openai",
      key: "sk-openai-2222",
    });
    expect(consoleError).not.toHaveBeenCalled();

    // If users.llmProvider is manually cleared to null while a key exists, falls back defensively.
    await db.update(users).set({ llmProvider: null }).where(eq(users.id, user.id));
    await removeProviderKey(user.id, "anthropic");
    expect(await getActiveLlmProvider(user.id)).toBe("openai");
    expect(await getActiveLlmProviderKey(user.id)).toEqual({
      status: "ok",
      provider: "openai",
      key: "sk-openai-2222",
    });

    // Corrupting the active key reports unreadable with the provider name.
    await db
      .update(providerKeys)
      .set({ encryptedKey: "corrupt-openai-ciphertext" })
      .where(and(eq(providerKeys.userId, user.id), eq(providerKeys.provider, "openai")));
    expect(await getActiveLlmProviderKey(user.id)).toEqual({ status: "unreadable", provider: "openai" });
  });
});

describe("0017 migration backfill", () => {
  it("backfills users.llm_provider = 'anthropic' only for users who already have an Anthropic key", async () => {
    const pg = new PGlite();
    const drizzleDir = path.resolve(import.meta.dirname, "../../../drizzle");
    const files = fs
      .readdirSync(drizzleDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    // Apply all migrations before 0017.
    for (const file of files.filter((f) => !f.startsWith("0017_"))) {
      await pg.exec(fs.readFileSync(path.join(drizzleDir, file), "utf8"));
    }

    await pg.exec(`
      INSERT INTO users (id, email) VALUES
        ('00000000-0000-0000-0000-000000000001', 'with-ant@example.com'),
        ('00000000-0000-0000-0000-000000000002', 'dg-only@example.com'),
        ('00000000-0000-0000-0000-000000000003', 'no-keys@example.com');
      INSERT INTO provider_keys (user_id, provider, encrypted_key, key_hint) VALUES
        ('00000000-0000-0000-0000-000000000001', 'anthropic', 'enc', '1234'),
        ('00000000-0000-0000-0000-000000000002', 'deepgram', 'enc', '5678');
    `);

    const migration0017 = files.find((f) => f.startsWith("0017_"));
    expect(migration0017).toBeDefined();
    await pg.exec(fs.readFileSync(path.join(drizzleDir, migration0017!), "utf8"));

    const res = await pg.query<{ email: string; llm_provider: string | null }>(
      "SELECT email, llm_provider FROM users ORDER BY email",
    );
    expect(res.rows).toEqual([
      { email: "dg-only@example.com", llm_provider: null },
      { email: "no-keys@example.com", llm_provider: null },
      { email: "with-ant@example.com", llm_provider: "anthropic" },
    ]);
    await pg.close();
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
