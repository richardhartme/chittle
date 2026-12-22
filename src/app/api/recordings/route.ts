import { randomUUID } from "node:crypto";

import { z } from "zod";

import { db } from "@/db";
import { recordings } from "@/db/schema";
import { startAssessment } from "@/lib/assessment";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { getTargetRole } from "@/lib/roles";
import { getStorage } from "@/lib/storage";
import { getStory } from "@/lib/stories";
import { findTopic } from "@/lib/topics/next-topic";

const RECORDING_UPLOAD_LIMIT = 10;
const RECORDING_UPLOAD_WINDOW_MS = 10 * 60 * 1000;

const querySchema = z.object({
  topicId: z.uuid(),
  durationSeconds: z.coerce.number().int().min(0),
  storyId: z.uuid().optional(),
  targetRoleId: z.uuid().optional(),
});

const EXTENSIONS: Record<string, string> = {
  "video/webm": "webm",
  "video/mp4": "mp4",
  "video/x-matroska": "mkv",
  "audio/webm": "webm",
  "audio/mp4": "m4a",
};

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
  if (!mimeType.startsWith("video/") && !mimeType.startsWith("audio/")) {
    return Response.json({ error: "Recordings must be audio or video." }, { status: 415 });
  }
  if (!request.body) return Response.json({ error: "The upload was empty." }, { status: 400 });

  const topic = await findTopic(user.id, query.data.topicId);
  if (!topic) return Response.json({ error: "That topic doesn't exist." }, { status: 400 });

  let storyId: string | null = null;
  if (query.data.storyId) {
    // Scoped to the signed-in user, so another speaker's story is treated as unknown.
    const story = await getStory(user.id, query.data.storyId);
    if (!story) return Response.json({ error: "That story doesn't exist." }, { status: 400 });
    storyId = story.id;
  }

  let targetRoleId: string | null = null;
  if (query.data.targetRoleId) {
    const role = await getTargetRole(user.id, query.data.targetRoleId);
    if (!role) return Response.json({ error: "That target role doesn't exist." }, { status: 400 });
    targetRoleId = role.id;
  }

  const id = randomUUID();
  const storageKey = `${user.id}/${id}.${EXTENSIONS[mimeType] ?? "bin"}`;
  const storage = getStorage();

  const sizeBytes = await storage.put(storageKey, request.body);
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
    await storage.delete(storageKey);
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
