import { randomUUID } from "node:crypto";

import { z } from "zod";

import { db } from "@/db";
import { recordings } from "@/db/schema";
import { startAssessment } from "@/lib/assessment";
import { getCurrentUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { getTargetRole } from "@/lib/roles";
import { getStorage, PayloadTooLargeError } from "@/lib/storage";
import { getStory } from "@/lib/stories";
import { findTopic } from "@/lib/topics/next-topic";

const MAX_DURATION_SECONDS = 86_400;
const RECORDING_UPLOAD_LIMIT = 10;
const RECORDING_UPLOAD_WINDOW_MS = 10 * 60 * 1000;

const querySchema = z.object({
  topicId: z.uuid(),
  durationSeconds: z
    .string()
    .regex(/^\d+$/)
    .transform((value) => Number(value))
    .pipe(z.number().int().min(0).max(MAX_DURATION_SECONDS)),
  storyId: z.uuid().optional(),
  targetRoleId: z.uuid().optional(),
});

type MediaFormat = {
  extension: string;
  headerBytes: number;
  matches: (header: Uint8Array) => boolean;
};

function hasBytesAt(buf: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (buf.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (buf[offset + i] !== expected[i]) return false;
  }
  return true;
}

const isEbml = (header: Uint8Array) => hasBytesAt(header, 0, [0x1a, 0x45, 0xdf, 0xa3]);
const isMp4 = (header: Uint8Array) => hasBytesAt(header, 4, [0x66, 0x74, 0x79, 0x70]); // "ftyp"
const isOgg = (header: Uint8Array) => hasBytesAt(header, 0, [0x4f, 0x67, 0x67, 0x53]); // "OggS"
const isWav = (header: Uint8Array) =>
  hasBytesAt(header, 0, [0x52, 0x49, 0x46, 0x46]) && hasBytesAt(header, 8, [0x57, 0x41, 0x56, 0x45]); // "RIFF" + "WAVE"

const ALLOWED_MEDIA: Record<string, MediaFormat> = {
  "video/webm": { extension: "webm", headerBytes: 4, matches: isEbml },
  "video/mp4": { extension: "mp4", headerBytes: 8, matches: isMp4 },
  "video/x-matroska": { extension: "mkv", headerBytes: 4, matches: isEbml },
  "audio/webm": { extension: "webm", headerBytes: 4, matches: isEbml },
  "audio/mp4": { extension: "m4a", headerBytes: 8, matches: isMp4 },
  "audio/ogg": { extension: "ogg", headerBytes: 4, matches: isOgg },
  "audio/wav": { extension: "wav", headerBytes: 12, matches: isWav },
};

type InspectedStream =
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "ok"; stream: ReadableStream<Uint8Array> };

async function inspectMediaStream(body: ReadableStream<Uint8Array>, format: MediaFormat): Promise<InspectedStream> {
  const reader = body.getReader();
  const buffered: Uint8Array[] = [];
  let bufferedBytes = 0;
  let streamDone = false;

  try {
    while (bufferedBytes < format.headerBytes) {
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        break;
      }
      if (value.byteLength > 0) {
        buffered.push(value);
        bufferedBytes += value.byteLength;
      }
    }
  } catch (err) {
    await reader.cancel().catch(() => {});
    throw err;
  }

  if (bufferedBytes === 0) return { status: "empty" };

  const header = new Uint8Array(Math.min(bufferedBytes, format.headerBytes));
  let offset = 0;
  for (const chunk of buffered) {
    const slice = chunk.subarray(0, header.length - offset);
    header.set(slice, offset);
    offset += slice.length;
    if (offset >= header.length) break;
  }

  if (!format.matches(header)) {
    await reader.cancel().catch(() => {});
    return { status: "invalid" };
  }

  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (index < buffered.length) {
        controller.enqueue(buffered[index++]);
        return;
      }
      if (streamDone) {
        controller.close();
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        controller.close();
      } else if (value.byteLength > 0) {
        controller.enqueue(value);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => {});
    },
  });

  return { status: "ok", stream };
}

function isClientAbortError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (!(err instanceof Error)) return false;
  if (err.name === "AbortError") return true;
  const code = (err as NodeJS.ErrnoException).code;
  return code === "ABORT_ERR" || code === "ERR_STREAM_PREMATURE_CLOSE" || code === "ECONNRESET";
}

/**
 * Uploads a recording. The request body is the raw audio or video stream, its
 * Content-Type is the recorder's MIME type, and metadata travels in the query. If the speaker has
 * saved their provider keys, assessment starts in the background.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });

  const limit = checkRateLimit({
    key: `recording-upload:user:${user.id}`,
    limit: RECORDING_UPLOAD_LIMIT,
    windowMs: RECORDING_UPLOAD_WINDOW_MS,
  });
  if (!limit.allowed) {
    return rateLimitResponse(limit, "Too many recordings uploaded. Try again shortly.");
  }

  const url = new URL(request.url);
  const query = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!query.success) return Response.json({ error: "The recording's details are invalid." }, { status: 400 });

  const contentType = request.headers.get("content-type") ?? "";
  const mimeType = contentType.split(";")[0].trim().toLowerCase();
  const mediaFormat = Object.hasOwn(ALLOWED_MEDIA, mimeType) ? ALLOWED_MEDIA[mimeType] : undefined;
  if (!mediaFormat) {
    return Response.json({ error: "Recordings must be a supported audio or video format." }, { status: 415 });
  }
  if (!request.body) return Response.json({ error: "The upload was empty." }, { status: 400 });

  const maxBytes = env.maxRecordingBytes;
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (/^\d+$/.test(trimmed)) {
      const declaredBytes = Number(trimmed);
      if (!Number.isSafeInteger(declaredBytes) || declaredBytes > maxBytes) {
        return Response.json({ error: "The recording is too large." }, { status: 413 });
      }
    }
  }

  // Scoped to the signed-in user, so another speaker's private topic, story, or role is treated as unknown.
  const [topic, story, role] = await Promise.all([
    findTopic(user.id, query.data.topicId),
    query.data.storyId ? getStory(user.id, query.data.storyId) : Promise.resolve(null),
    query.data.targetRoleId ? getTargetRole(user.id, query.data.targetRoleId) : Promise.resolve(null),
  ]);
  if (!topic) return Response.json({ error: "That topic doesn't exist." }, { status: 400 });
  if (query.data.storyId && !story) return Response.json({ error: "That story doesn't exist." }, { status: 400 });
  if (query.data.targetRoleId && !role) {
    return Response.json({ error: "That target role doesn't exist." }, { status: 400 });
  }
  const storyId = story?.id ?? null;
  const targetRoleId = role?.id ?? null;

  let inspected: InspectedStream;
  try {
    inspected = await inspectMediaStream(request.body, mediaFormat);
  } catch (err) {
    if (isClientAbortError(err, request.signal)) {
      return Response.json({ error: "The upload was interrupted." }, { status: 400 });
    }
    throw err;
  }
  if (inspected.status === "empty") return Response.json({ error: "The upload was empty." }, { status: 400 });
  if (inspected.status === "invalid") {
    return Response.json({ error: "The recording's file format isn't supported." }, { status: 415 });
  }

  const id = randomUUID();
  const storageKey = `${user.id}/${id}.${mediaFormat.extension}`;
  const storage = getStorage();

  let sizeBytes: number;
  try {
    sizeBytes = await storage.put(storageKey, inspected.stream, { maxBytes });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return Response.json({ error: "The recording is too large." }, { status: 413 });
    }
    if (isClientAbortError(err, request.signal)) {
      return Response.json({ error: "The upload was interrupted." }, { status: 400 });
    }
    throw err;
  }
  if (sizeBytes === 0) {
    await storage.delete(storageKey);
    return Response.json({ error: "The upload was empty." }, { status: 400 });
  }

  try {
    await db.insert(recordings).values({
      id,
      userId: user.id,
      topicId: topic.id,
      storyId,
      targetRoleId,
      storageKey,
      mimeType,
      sizeBytes,
      durationSeconds: query.data.durationSeconds,
    });
  } catch (err) {
    await storage.delete(storageKey).catch((cleanupErr) => {
      console.error(
        `Couldn't remove orphaned recording ${storageKey}:`,
        cleanupErr instanceof Error ? cleanupErr.message : cleanupErr,
      );
    });
    throw err;
  }

  // The recording is saved either way, so a failure to start assessing mustn't fail the upload.
  try {
    await startAssessment({ id, userId: user.id });
  } catch (err) {
    console.error(`Couldn't start assessing recording ${id}:`, err instanceof Error ? err.message : err);
  }

  return Response.json({ id }, { status: 201 });
}
