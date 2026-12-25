import { randomBytes } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";

import Anthropic, { APIConnectionError, AuthenticationError, PermissionDeniedError } from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import OpenAI, { APIConnectionError as OpenAIConnectionError, AuthenticationError as OpenAIAuthError } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requestLoginLink, verifyLoginLink } from "@/app/auth/actions";
import { magicLinks, providerKeys, recordings, sessions, topics, userSeenTopics, users } from "@/db/schema";
import { sendMagicLinkEmail } from "@/lib/auth/email";
import { getActiveLlmProvider, getProviderKeys } from "@/lib/provider-keys";
import { resetRateLimits, setRateLimitClock } from "@/lib/rate-limit";
import { signIn } from "@/test/auth";
import { listModels, resetClaudeMock } from "@/test/claude";
import { createCategory, createCustomTopic, createRecording, createTopic, createUser, db, resetDb } from "@/test/db";
import { formDataOf as form } from "@/test/form";
import { cookieJar, redirectedTo, refresh, resetNextMocks } from "@/test/next";
import { listModels as listOpenAIModels, resetOpenAIMock } from "@/test/openai";
import { streamOf, withTempStorage } from "@/test/storage";

import { deleteAccount, removeProviderKey, saveProviderKey, setActiveLlmProvider } from "./actions";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
vi.mock("@/lib/auth/email", () => ({ sendMagicLinkEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

const temp = withTempStorage();

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  resetClaudeMock();
  resetOpenAIMock();
  resetRateLimits();
  vi.mocked(sendMagicLinkEmail).mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.restoreAllMocks());

describe("deleteAccount", () => {
  let topicId: string;

  beforeEach(async () => {
    topicId = (await createTopic((await createCategory("a")).id, "A topic")).id;
  });

  it("requires sign-in", async () => {
    expect(await redirectedTo(() => deleteAccount(form({})))).toBe("/login");
  });

  it("refuses unless the email is typed to confirm", async () => {
    const user = await signIn("me@example.com");

    expect(await redirectedTo(() => deleteAccount(form({ confirm: "someone@else.com" })))).toBe(
      "/account?error=confirm",
    );
    expect(await redirectedTo(() => deleteAccount(new FormData()))).toBe("/account?error=confirm");

    expect(await db.select().from(users).where(eq(users.id, user.id))).toHaveLength(1);
  });

  it("deletes the account, everything it owns and its stored files", async () => {
    const user = await signIn("me@example.com");
    const recording = await createRecording(user.id, topicId);
    await temp.storage().put(recording.storageKey, streamOf("video"));
    await db.insert(userSeenTopics).values({ userId: user.id, topicId });
    // A custom topic with a recording: the recording's foreign key restricts deleting the topic.
    const [{ categoryId }] = await db.select().from(topics);
    const custom = await createCustomTopic(user.id, categoryId, "Mine");
    await createRecording(user.id, custom.id);
    await db
      .insert(providerKeys)
      .values({ userId: user.id, provider: "deepgram", encryptedKey: "ciphertext", keyHint: "abcd" });

    expect(await redirectedTo(() => deleteAccount(form({ confirm: "me@example.com" })))).toBe("/");

    expect(await db.select().from(users)).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(await db.select().from(recordings)).toHaveLength(0);
    expect(await db.select().from(userSeenTopics)).toHaveLength(0);
    expect(await db.select().from(providerKeys)).toHaveLength(0);
    expect((await db.select().from(topics)).map((t) => t.id)).toEqual([topicId]);
    await expect(stat(path.join(temp.root, user.id))).rejects.toThrow();
    expect(cookieJar.has("chittle_session")).toBe(false);
  });

  it("leaves other users' data alone", async () => {
    const other = await createUser();
    const otherRecording = await createRecording(other.id, topicId);
    await temp.storage().put(otherRecording.storageKey, streamOf("video"));
    await signIn("me@example.com");

    await redirectedTo(() => deleteAccount(form({ confirm: "me@example.com" })));

    expect((await db.select().from(users)).map((u) => u.id)).toEqual([other.id]);
    expect(await db.select().from(recordings)).toHaveLength(1);
    await expect(stat(path.join(temp.root, otherRecording.storageKey))).resolves.toBeDefined();
  });

  it("accepts case- and whitespace-variant email confirmation", async () => {
    await signIn("me@example.com");

    expect(await redirectedTo(() => deleteAccount(form({ confirm: "  Me@Example.COM \n" })))).toBe("/");
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it("revokes pending magic links for the deleted email so a prior link cannot recreate the account", async () => {
    await requestLoginLink(undefined, form({ email: "me@example.com" }));
    const link = vi.mocked(sendMagicLinkEmail).mock.calls.at(-1)![1];
    const priorToken = new URL(link).searchParams.get("token")!;

    await signIn("me@example.com");
    expect(await redirectedTo(() => deleteAccount(form({ confirm: "me@example.com" })))).toBe("/");

    expect(await db.select().from(magicLinks)).toHaveLength(0);
    expect(await redirectedTo(() => verifyLoginLink(form({ token: priorToken })))).toBe("/login?error=invalid");
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it("preserves stored files and rolls back DB deletions if the database transaction fails", async () => {
    const user = await signIn("me@example.com");
    const recording = await createRecording(user.id, topicId);
    await temp.storage().put(recording.storageKey, streamOf("video"));

    await db.execute(sql`
      create or replace function fail_user_delete() returns trigger as $$
      begin
        raise exception 'simulated delete failure';
      end;
      $$ language plpgsql;
    `);
    await db.execute(sql`
      create trigger fail_user_delete_trigger
      before delete on users
      for each row execute function fail_user_delete();
    `);

    try {
      await expect(deleteAccount(form({ confirm: "me@example.com" }))).rejects.toThrow();
    } finally {
      await db.execute(sql`drop trigger if exists fail_user_delete_trigger on users`);
      await db.execute(sql`drop function if exists fail_user_delete`);
    }

    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(recordings)).toHaveLength(1);
    await expect(stat(path.join(temp.root, recording.storageKey))).resolves.toBeDefined();
    expect(cookieJar.has("chittle_session")).toBe(true);
  });

  it("logs and still completes deletion if removing stored files fails after the DB transaction commits", async () => {
    const user = await signIn("me@example.com");
    const recording = await createRecording(user.id, topicId);
    await temp.storage().put(recording.storageKey, streamOf("video"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(temp.storage(), "deletePrefix").mockRejectedValueOnce(new Error("disk offline"));

    expect(await redirectedTo(() => deleteAccount(form({ confirm: "me@example.com" })))).toBe("/");

    expect(await db.select().from(users)).toHaveLength(0);
    expect(cookieJar.has("chittle_session")).toBe(false);
    expect(errorLog).toHaveBeenCalled();
  });
});

describe("saveProviderKey", () => {
  const deepgramFetch = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    deepgramFetch.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", deepgramFetch);
    listModels.mockReset().mockResolvedValue({ data: [] });
  });

  const save = (fields: Record<string, string>) => saveProviderKey(undefined, form(fields));

  it("checks a Deepgram key against Deepgram and stores it encrypted with its last four characters", async () => {
    const user = await signIn();

    expect(await save({ provider: "deepgram", key: "dg-secret-abcd" })).toEqual({ saved: true });

    const [url, init] = deepgramFetch.mock.calls[0];
    expect(url instanceof Request ? url.url : url.toString()).toBe("https://api.deepgram.com/v1/projects");
    expect(new Headers(init?.headers).get("authorization")).toBe("Token dg-secret-abcd");

    const [row] = await db.select().from(providerKeys);
    expect(row).toMatchObject({ userId: user.id, provider: "deepgram", keyHint: "abcd" });
    expect(row.encryptedKey).not.toContain("dg-secret");
    expect(refresh).toHaveBeenCalled();
  });

  it("checks an Anthropic key by listing models with it", async () => {
    const user = await signIn();

    expect(await save({ provider: "anthropic", key: "sk-ant-secret-wxyz" })).toEqual({ saved: true });

    expect(Anthropic).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: "sk-ant-secret-wxyz" }));
    expect(listModels).toHaveBeenCalled();
    expect(await getProviderKeys(user.id)).toEqual({ anthropic: "sk-ant-secret-wxyz" });
  });

  it("trims whitespace pasted around the key", async () => {
    const user = await signIn();
    await save({ provider: "deepgram", key: "  dg-secret-abcd\n" });
    expect(await getProviderKeys(user.id)).toEqual({ deepgram: "dg-secret-abcd" });
  });

  it("rejects keys containing internal whitespace", async () => {
    await signIn();
    expect(await save({ provider: "deepgram", key: "dg secret abcd" })).toEqual({
      error: "Provider keys can't contain spaces or line breaks.",
    });
    expect(deepgramFetch).not.toHaveBeenCalled();
  });

  it.each([401, 403])("rejects a Deepgram key the provider answers %i to, without storing it", async (status) => {
    await signIn();
    deepgramFetch.mockResolvedValue(new Response("{}", { status }));

    expect(await save({ provider: "deepgram", key: "dg-wrong" })).toEqual({ error: "The provider rejected that key." });
    expect(await db.select().from(providerKeys)).toHaveLength(0);
  });

  it.each([
    ["401", new AuthenticationError(401, undefined, "invalid x-api-key", new Headers())],
    ["403", new PermissionDeniedError(403, undefined, "forbidden", new Headers())],
  ])("rejects an Anthropic key the provider answers %s to, without storing it", async (_status, error) => {
    await signIn();
    listModels.mockRejectedValue(error);

    expect(await save({ provider: "anthropic", key: "sk-wrong" })).toEqual({
      error: "The provider rejected that key.",
    });
    expect(await db.select().from(providerKeys)).toHaveLength(0);
  });

  it("asks to try again, without storing the key, when Deepgram can't be reached or fails", async () => {
    await signIn();
    deepgramFetch.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await save({ provider: "deepgram", key: "dg-secret-abcd" })).toEqual({
      error: "Couldn't check the key. Try again.",
    });

    deepgramFetch.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    expect(await save({ provider: "deepgram", key: "dg-secret-abcd" })).toEqual({
      error: "Couldn't check the key. Try again.",
    });
    expect(await db.select().from(providerKeys)).toHaveLength(0);
  });

  it("asks to try again, without storing the key, when Anthropic can't be reached", async () => {
    await signIn();
    listModels.mockRejectedValue(new APIConnectionError({ message: "Connection error." }));

    expect(await save({ provider: "anthropic", key: "sk-ant" })).toEqual({
      error: "Couldn't check the key. Try again.",
    });
    expect(await db.select().from(providerKeys)).toHaveLength(0);
  });

  it("replaces an earlier key for the same provider", async () => {
    const user = await signIn();
    await save({ provider: "deepgram", key: "dg-old-1111" });
    await save({ provider: "deepgram", key: "dg-new-2222" });

    const rows = await db.select().from(providerKeys);
    expect(rows).toHaveLength(1);
    expect(rows[0].keyHint).toBe("2222");
    expect(await getProviderKeys(user.id)).toEqual({ deepgram: "dg-new-2222" });
  });

  it.each([
    ["isn't set", ""],
    ["is the wrong length", randomBytes(16).toString("base64")],
  ])("fails clearly, without calling the provider, when ENCRYPTION_KEY %s", async (_case, value) => {
    await signIn();
    vi.stubEnv("ENCRYPTION_KEY", value);

    expect(await save({ provider: "deepgram", key: "dg-secret-abcd" })).toEqual({
      error: "This server can't save keys because its ENCRYPTION_KEY is missing or invalid.",
    });
    expect(deepgramFetch).not.toHaveBeenCalled();
    expect(await db.select().from(providerKeys)).toHaveLength(0);
  });

  it("checks an OpenAI key by listing models with it and handles rejections and outages", async () => {
    const user = await signIn();

    expect(await save({ provider: "openai", key: "sk-proj-secret-9876" })).toEqual({ saved: true });
    expect(OpenAI).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: "sk-proj-secret-9876", maxRetries: 0 }));
    expect(listOpenAIModels).toHaveBeenCalledTimes(1);
    expect(await getProviderKeys(user.id)).toEqual({ openai: "sk-proj-secret-9876" });
    expect(await getActiveLlmProvider(user.id)).toBe("openai");

    listOpenAIModels.mockRejectedValueOnce(new OpenAIAuthError(401, undefined, "bad key", new Headers()));
    expect(await save({ provider: "openai", key: "sk-proj-wrong" })).toEqual({
      error: "The provider rejected that key.",
    });

    listOpenAIModels.mockRejectedValueOnce(new OpenAIConnectionError({ message: "offline" }));
    expect(await save({ provider: "openai", key: "sk-proj-offline" })).toEqual({
      error: "Couldn't check the key. Try again.",
    });
  });

  it("rejects an empty key or an unknown provider", async () => {
    await signIn();
    expect(await save({ provider: "deepgram", key: "   " })).toEqual({ error: "Paste a key to save." });
    expect(await save({ provider: "unknown-provider", key: "sk-x" })).toEqual({ error: "Unknown provider." });
    expect(deepgramFetch).not.toHaveBeenCalled();
  });

  it("requires sign-in", async () => {
    expect(await redirectedTo(() => save({ provider: "deepgram", key: "dg" }))).toBe("/login");
  });

  it("rate-limits repeated provider key checks per speaker without calling the provider once throttled", async () => {
    let now = 3_000_000;
    setRateLimitClock(() => now);
    await signIn("alice@example.com");
    const aliceCookie = cookieJar.get("chittle_session")!;

    for (let i = 0; i < 10; i++) {
      expect(await save({ provider: "deepgram", key: `dg-key-000${i}` })).toEqual({ saved: true });
    }
    expect(deepgramFetch).toHaveBeenCalledTimes(10);

    expect(await save({ provider: "deepgram", key: "dg-key-over" })).toEqual({
      error: "Too many key checks. Try again in a few minutes.",
    });
    expect(deepgramFetch).toHaveBeenCalledTimes(10);

    // Another speaker is unaffected.
    await signIn("bob@example.com");
    expect(await save({ provider: "deepgram", key: "dg-bob-1234" })).toEqual({ saved: true });

    // Once the 10-minute window elapses, Alice can check a key again.
    now += 10 * 60 * 1000;
    cookieJar.set("chittle_session", aliceCookie);
    expect(await save({ provider: "deepgram", key: "dg-key-after" })).toEqual({ saved: true });
  });
});

describe("removeProviderKey", () => {
  beforeEach(() => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    listModels.mockReset().mockResolvedValue({ data: [] });
  });

  it("removes only the signed-in speaker's key for that provider", async () => {
    await signIn();
    await saveProviderKey(undefined, form({ provider: "deepgram", key: "dg-other-1111" }));
    await signIn();
    await saveProviderKey(undefined, form({ provider: "deepgram", key: "dg-mine-2222" }));
    await saveProviderKey(undefined, form({ provider: "anthropic", key: "sk-mine-3333" }));

    await removeProviderKey(form({ provider: "deepgram" }));

    const rows = await db.select().from(providerKeys);
    expect(rows.map((r) => `${r.provider}:${r.keyHint}`).sort()).toEqual(["anthropic:3333", "deepgram:1111"]);
  });

  it("requires sign-in", async () => {
    expect(await redirectedTo(() => removeProviderKey(form({ provider: "deepgram" })))).toBe("/login");
  });
});

describe("setActiveLlmProvider", () => {
  beforeEach(() => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    listModels.mockReset().mockResolvedValue({ data: [] });
    listOpenAIModels.mockReset().mockResolvedValue({ data: [] });
  });

  it("switches the active AI provider when a key is saved, rejects invalid or unsaved providers, and requires sign-in", async () => {
    expect(await redirectedTo(() => setActiveLlmProvider(undefined, form({ provider: "openai" })))).toBe("/login");

    const user = await signIn();
    expect(await setActiveLlmProvider(undefined, form({ provider: "deepgram" }))).toEqual({
      error: "Unknown AI provider.",
    });

    await saveProviderKey(undefined, form({ provider: "anthropic", key: "sk-ant-1111" }));
    expect(await setActiveLlmProvider(undefined, form({ provider: "openai" }))).toEqual({
      error: "Save an OpenAI key before making it active.",
    });

    await saveProviderKey(undefined, form({ provider: "openai", key: "sk-proj-2222" }));
    refresh.mockClear();
    expect(await setActiveLlmProvider(undefined, form({ provider: "openai" }))).toEqual({ saved: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await getActiveLlmProvider(user.id)).toBe("openai");
  });
});
