import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { eq } from "drizzle-orm";
import { AuthenticationError as OpenAIAuthError } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { assessments, recordings, targetRoles, topics, transcripts } from "@/db/schema";
import { SCORING_VERSION } from "@/lib/assessment/version";
import { resetRateLimits, setRateLimitClock } from "@/lib/rate-limit";
import { signIn } from "@/test/auth";
import { resetClaudeMock, stream as claudeStream } from "@/test/claude";
import {
  createCategory,
  createCustomTopic,
  createStory,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { saveTestKeys } from "@/test/keys";
import { afterSettled, cookieJar, resetNextMocks } from "@/test/next";
import { openaiFails, resetOpenAIMock, stream as openaiStream } from "@/test/openai";
import { withTempStorage } from "@/test/storage";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/server", async () => (await import("@/test/next")).serverMock);
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));
vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));

import { POST } from "./route";

const temp = withTempStorage();

let topicId: string;

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  resetClaudeMock();
  resetOpenAIMock();
  resetRateLimits();
  topicId = (await createTopic((await createCategory("a")).id, "A topic")).id;
});

afterEach(() => vi.restoreAllMocks());

const deepgramSuccess = {
  metadata: { duration: 2 },
  results: {
    channels: [
      {
        alternatives: [
          {
            transcript: "Hello there.",
            words: [{ word: "hello", punctuated_word: "Hello", start: 0, end: 0.5, confidence: 0.99 }],
          },
        ],
      },
    ],
  },
};

const concatBytes = (...parts: (Uint8Array | string)[]) => {
  const encoded = parts.map((p) => (typeof p === "string" ? new TextEncoder().encode(p) : p));
  const out = new Uint8Array(encoded.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of encoded) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

const webmBytes = (payload = "video-bytes") => concatBytes(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), payload);
const mp4Bytes = (payload = "mp4-bytes") => concatBytes(new Uint8Array([0x00, 0x00, 0x00, 0x18]), "ftypisom", payload);
const oggBytes = (payload = "ogg-bytes") => concatBytes("OggS", payload);
const wavBytes = (payload = "wav-bytes") => concatBytes("RIFF", new Uint8Array([0x24, 0, 0, 0]), "WAVE", payload);

function upload(
  body: BodyInit | null = webmBytes(),
  {
    contentType = "video/webm",
    query,
    headers: extraHeaders,
  }: { contentType?: string | null; query?: Record<string, string>; headers?: Record<string, string> } = {},
) {
  const params = new URLSearchParams({ topicId, durationSeconds: "42", ...query });
  const headers = new Headers(extraHeaders);
  if (contentType) headers.set("Content-Type", contentType);
  return POST(
    new Request(`http://localhost/api/recordings?${params}`, {
      method: "POST",
      headers,
      body,
      ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
    } as RequestInit),
  );
}

const filesStored = async () => {
  try {
    return (await readdir(temp.root, { recursive: true, withFileTypes: true })).filter((e) => e.isFile());
  } catch {
    return [];
  }
};

describe("POST /api/recordings", () => {
  it("requires sign-in", async () => {
    const res = await upload();
    expect(res.status).toBe(401);
    expect(await filesStored()).toHaveLength(0);
  });

  describe("when signed in", () => {
    it("stores the file under the user's prefix and records its metadata", async () => {
      const user = await signIn();
      const body = webmBytes("video-bytes");

      const res = await upload(body);

      expect(res.status).toBe(201);
      const { id } = await res.json();
      const [row] = await db.select().from(recordings);
      expect(row).toMatchObject({
        id,
        userId: user.id,
        topicId,
        storyId: null,
        mimeType: "video/webm",
        sizeBytes: body.byteLength,
        durationSeconds: 42,
        storageKey: `${user.id}/${id}.webm`,
      });
      expect(row).not.toHaveProperty("prepSeconds");
      expect(new Uint8Array(await readFile(path.join(temp.root, row.storageKey)))).toEqual(body);
    });

    it("strips codec parameters from the MIME type and normalises its case", async () => {
      await signIn();
      const res = await upload(webmBytes(), { contentType: "Video/WebM;codecs=vp9,opus" });

      expect(res.status).toBe(201);
      expect((await db.select().from(recordings))[0].mimeType).toBe("video/webm");
    });

    it.each([
      ["video/webm", "webm", webmBytes()],
      ["video/mp4", "mp4", mp4Bytes()],
      ["video/x-matroska", "mkv", webmBytes()],
      ["audio/webm", "webm", webmBytes()],
      ["audio/mp4", "m4a", mp4Bytes()],
      ["audio/ogg", "ogg", oggBytes()],
      ["audio/wav", "wav", wavBytes()],
    ])("accepts allowlisted %s with valid magic bytes and stores .%s", async (contentType, extension, body) => {
      await signIn();
      const res = await upload(body, { contentType });
      expect(res.status).toBe(201);
      expect((await db.select().from(recordings))[0].storageKey).toMatch(new RegExp(`\\.${extension}$`));
    });

    it("validates magic bytes split across small stream chunks without corrupting stored bytes", async () => {
      await signIn();
      const full = wavBytes("hello-wav-data");
      const chunked = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < full.length; i += 2) {
            controller.enqueue(full.subarray(i, i + 2));
          }
          controller.close();
        },
      });

      const res = await upload(chunked, { contentType: "audio/wav" });

      expect(res.status).toBe(201);
      const [row] = await db.select().from(recordings);
      expect(row.sizeBytes).toBe(full.byteLength);
      expect(new Uint8Array(await readFile(path.join(temp.root, row.storageKey)))).toEqual(full);
    });

    it("accepts a zero duration", async () => {
      await signIn();
      const res = await upload(webmBytes(), { query: { durationSeconds: "0" } });
      expect(res.status).toBe(201);
    });

    it.each([
      ["a missing topicId", { topicId: "" }],
      ["a non-uuid topicId", { topicId: "nope" }],
      ["an empty duration", { durationSeconds: "" }],
      ["a whitespace duration", { durationSeconds: "   " }],
      ["a scientific-notation duration", { durationSeconds: "1e3" }],
      ["a negative duration", { durationSeconds: "-1" }],
      ["a fractional duration", { durationSeconds: "1.5" }],
      ["an excessively large duration", { durationSeconds: "86401" }],
      ["an overflowing duration", { durationSeconds: "999999999999" }],
      ["a non-uuid targetRoleId", { targetRoleId: "nope" }],
    ])("rejects %s", async (_name, query) => {
      await signIn();
      const res = await upload(webmBytes(), { query });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "The recording's details are invalid." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("stores an audio-only recording with its audio MIME type", async () => {
      await signIn();
      const res = await upload(webmBytes("audio-bytes"), { contentType: "audio/webm;codecs=opus" });

      expect(res.status).toBe(201);
      expect((await db.select().from(recordings))[0].mimeType).toBe("audio/webm");
    });

    it.each(["video/quicktime", "audio/mpeg", "image/png", "application/octet-stream", "text/plain", null])(
      "rejects unlisted content type %s before storing anything",
      async (contentType) => {
        await signIn();
        const res = await upload(webmBytes(), { contentType });
        expect(res.status).toBe(415);
        expect(await db.select().from(recordings)).toHaveLength(0);
        expect(await filesStored()).toHaveLength(0);
      },
    );

    it.each([
      ["HTML spoofed as video/webm", "video/webm", "<html><body>not media</body></html>"],
      ["truncated header for video/webm", "video/webm", new Uint8Array([0x1a, 0x45])],
      ["WebM bytes spoofed as video/mp4", "video/mp4", webmBytes()],
      ["MP4 bytes spoofed as audio/ogg", "audio/ogg", mp4Bytes()],
      ["RIFF AVI bytes spoofed as audio/wav", "audio/wav", concatBytes("RIFF", new Uint8Array([0, 0, 0, 0]), "AVI ")],
    ])("rejects %s and leaves no file on disk", async (_name, contentType, body) => {
      await signIn();
      const res = await upload(body, { contentType });
      expect(res.status).toBe(415);
      expect(await db.select().from(recordings)).toHaveLength(0);
      expect(await filesStored()).toHaveLength(0);
    });

    it("rejects a request with no body", async () => {
      await signIn();
      const res = await upload(null);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "The upload was empty." });
    });

    it("rejects an empty body and leaves no file behind", async () => {
      await signIn();
      const res = await upload("");
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "The upload was empty." });
      expect(await filesStored()).toHaveLength(0);
      expect(await db.select().from(recordings)).toHaveLength(0);
    });

    it("rejects an upload whose Content-Length exceeds the byte limit with 413 before storing anything", async () => {
      await signIn();
      const res = await upload(webmBytes(), {
        headers: { "Content-Length": String(250 * 1024 * 1024 + 1) },
      });

      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "The recording is too large." });
      expect(await filesStored()).toHaveLength(0);
      expect(await db.select().from(recordings)).toHaveLength(0);
    });

    it("rejects an oversized streamed body with 413 and cleans up partial files", async () => {
      vi.stubEnv("MAX_RECORDING_BYTES", "16");
      await signIn();

      const bigStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(webmBytes("123456")); // 10 bytes
          controller.enqueue(new TextEncoder().encode("7890abcdef")); // +10 bytes = 20 > 16
          controller.close();
        },
      });

      const res = await upload(bigStream, { headers: { "Content-Length": "10" } });

      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "The recording is too large." });
      expect(await filesStored()).toHaveLength(0);
      expect(await db.select().from(recordings)).toHaveLength(0);
    });

    it("rejects an unknown topic before storing anything", async () => {
      await signIn();
      const res = await upload(webmBytes(), { query: { topicId: "00000000-0000-4000-8000-000000000000" } });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That topic doesn't exist." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("accepts the user's own custom topic", async () => {
      const user = await signIn();
      const [{ categoryId }] = await db.select().from(topics);
      const custom = await createCustomTopic(user.id, categoryId, "Mine");

      const res = await upload(webmBytes(), { query: { topicId: custom.id } });

      expect(res.status).toBe(201);
      expect((await db.select().from(recordings))[0].topicId).toBe(custom.id);
    });

    it("rejects another user's custom topic as unknown, before storing anything", async () => {
      await signIn();
      const [{ categoryId }] = await db.select().from(topics);
      const theirs = await createCustomTopic((await createUser()).id, categoryId, "Theirs");

      const res = await upload(webmBytes(), { query: { topicId: theirs.id } });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That topic doesn't exist." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("links the recording to the speaker's own story when storyId is given", async () => {
      const user = await signIn();
      const story = await createStory(user.id, { title: "Zero-downtime migration" });

      const res = await upload(webmBytes(), { query: { storyId: story.id } });

      expect(res.status).toBe(201);
      expect((await db.select().from(recordings))[0].storyId).toBe(story.id);
    });

    it("rejects a non-uuid storyId before storing anything", async () => {
      await signIn();

      const res = await upload(webmBytes(), { query: { storyId: "not-a-uuid" } });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "The recording's details are invalid." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("rejects an unknown storyId before storing anything", async () => {
      await signIn();

      const res = await upload(webmBytes(), { query: { storyId: "00000000-0000-4000-8000-000000000000" } });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That story doesn't exist." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("rejects another user's storyId as unknown, before storing anything", async () => {
      await signIn("speaker@example.com");
      const other = await createUser("other@example.com");
      const theirs = await createStory(other.id, { title: "Other user's story" });

      const res = await upload(webmBytes(), { query: { storyId: theirs.id } });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That story doesn't exist." });
      expect(await filesStored()).toHaveLength(0);
      expect(await db.select().from(recordings)).toHaveLength(0);
    });

    it("attaches an owned targetRoleId and detaches cleanly when the Target Role is deleted", async () => {
      const user = await signIn();
      const role = await createTargetRole(user.id, { title: "Staff Engineer", company: "Acme" });

      const res = await upload(webmBytes(), { query: { targetRoleId: role.id } });

      expect(res.status).toBe(201);
      const { id } = await res.json();
      expect((await db.select().from(recordings))[0]).toMatchObject({ id, targetRoleId: role.id });

      await db.delete(targetRoles).where(eq(targetRoles.id, role.id));

      const [afterDelete] = await db.select().from(recordings);
      expect(afterDelete.id).toBe(id);
      expect(afterDelete.targetRoleId).toBeNull();
    });

    it("rejects an unknown targetRoleId before storing anything", async () => {
      await signIn();

      const res = await upload(webmBytes(), { query: { targetRoleId: "00000000-0000-4000-8000-000000000000" } });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That target role doesn't exist." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("rejects another user's targetRoleId as unknown, before storing anything", async () => {
      await signIn();
      const theirs = await createTargetRole((await createUser()).id);

      const res = await upload(webmBytes(), { query: { targetRoleId: theirs.id } });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That target role doesn't exist." });
      expect(await filesStored()).toHaveLength(0);
    });

    it("removes the stored file if saving the row fails", async () => {
      await signIn();
      vi.spyOn(db, "insert").mockImplementationOnce(() => {
        throw new Error("db down");
      });

      await expect(upload(webmBytes())).rejects.toThrow("db down");
      expect(await filesStored()).toHaveLength(0);
    });

    it("preserves the original DB error when post-failure storage cleanup also fails", async () => {
      await signIn();
      vi.spyOn(db, "insert").mockImplementationOnce(() => {
        throw new Error("db insert boom");
      });
      vi.spyOn(temp.storage(), "delete").mockRejectedValueOnce(new Error("unlink EIO"));
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(upload(webmBytes())).rejects.toThrow("db insert boom");
      expect(consoleError).toHaveBeenCalled();
    });

    it("fails cleanly and leaves no orphan files when the upload stream aborts mid-transfer", async () => {
      await signIn();
      const abortingStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(webmBytes("partial-media"));
        },
        pull(controller) {
          controller.error(new DOMException("The operation was aborted.", "AbortError"));
        },
      });

      const res = await upload(abortingStream);
      expect(res.status).toBe(400);
      expect(await filesStored()).toHaveLength(0);
      expect(await db.select().from(recordings)).toHaveLength(0);
    });

    it("gives each upload its own id and file", async () => {
      await signIn();
      const a = (await (await upload(webmBytes("one"))).json()).id;
      const b = (await (await upload(webmBytes("two"))).json()).id;
      expect(a).not.toBe(b);
      expect(await filesStored()).toHaveLength(2);
    });

    it("returns 429 with Retry-After when a speaker exceeds the upload rate limit", async () => {
      let now = 1_000_000;
      setRateLimitClock(() => now);
      await signIn("alice@example.com");
      const aliceCookie = cookieJar.get("chittle_session")!;

      for (let i = 0; i < 10; i++) {
        expect((await upload(webmBytes(`take-${i}`))).status).toBe(201);
      }

      const limited = await upload(webmBytes("over-limit"));
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect(await filesStored()).toHaveLength(10);

      // Another speaker is unaffected.
      await signIn("bob@example.com");
      expect((await upload(webmBytes("bob-take"))).status).toBe(201);

      // After the 10-minute window elapses, Alice can upload again.
      now += 10 * 60 * 1000;
      cookieJar.set("chittle_session", aliceCookie);
      expect((await upload(webmBytes("alice-after"))).status).toBe(201);
    });

    describe("assessment", () => {
      it("starts an assessment and transcribes the recording when the speaker has both keys", async () => {
        const user = await signIn();
        await saveTestKeys(user.id);
        const fetch = vi.fn().mockResolvedValue(Response.json(deepgramSuccess));
        vi.stubGlobal("fetch", fetch);

        const res = await upload(webmBytes());
        expect(res.status).toBe(201);
        await afterSettled();

        const { id } = await res.json();
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(await db.select().from(assessments)).toMatchObject([
          { recordingId: id, status: "done", scoringVersion: SCORING_VERSION },
        ]);
        expect(await db.select().from(transcripts)).toMatchObject([{ recordingId: id, text: "Hello there." }]);
      });

      it("saves the recording without an assessment when the speaker has no keys", async () => {
        await signIn();
        const fetch = vi.fn();
        vi.stubGlobal("fetch", fetch);

        const res = await upload(webmBytes());
        await afterSettled();

        expect(res.status).toBe(201);
        expect(await db.select().from(recordings)).toHaveLength(1);
        expect(await db.select().from(assessments)).toHaveLength(0);
        expect(fetch).not.toHaveBeenCalled();
      });

      it("saves the recording without an assessment when only one key is saved", async () => {
        const user = await signIn();
        await saveTestKeys(user.id, { deepgram: "dg-only" });

        const res = await upload(webmBytes());
        await afterSettled();

        expect(res.status).toBe(201);
        expect(await db.select().from(assessments)).toHaveLength(0);
      });

      it("assesses with OpenAI when Deepgram + OpenAI are saved and stores provenance", async () => {
        const user = await signIn();
        await saveTestKeys(user.id, { deepgram: "dg-test-key", openai: "sk-proj-test" });
        const fetch = vi.fn().mockResolvedValue(Response.json(deepgramSuccess));
        vi.stubGlobal("fetch", fetch);

        const res = await upload(webmBytes());
        expect(res.status).toBe(201);
        await afterSettled();

        const { id } = await res.json();
        expect(openaiStream).toHaveBeenCalledTimes(2);
        expect(claudeStream).not.toHaveBeenCalled();
        expect(await db.select().from(assessments)).toMatchObject([
          {
            recordingId: id,
            status: "done",
            scoringVersion: SCORING_VERSION,
            llmProvider: "openai",
            llmModel: "gpt-5.4",
          },
        ]);
      });

      it("does not silently fall back to Anthropic when the active OpenAI key fails", async () => {
        const user = await signIn();
        await saveTestKeys(
          user.id,
          { deepgram: "dg-test-key", anthropic: "sk-ant-backup", openai: "sk-proj-active" },
          "openai",
        );
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(deepgramSuccess)));
        openaiFails(new OpenAIAuthError(401, { error: "bad" }, "bad key", new Headers()));

        const res = await upload(webmBytes());
        expect(res.status).toBe(201);
        await afterSettled();

        const { id } = await res.json();
        expect(claudeStream).not.toHaveBeenCalled();
        expect(await db.select().from(assessments)).toMatchObject([
          { recordingId: id, status: "failed", error: "OpenAI rejected the key." },
        ]);
      });
    });
  });
});
