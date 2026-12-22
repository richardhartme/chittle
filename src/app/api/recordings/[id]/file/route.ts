import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { recordings } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { type ByteRange, getStorage } from "@/lib/storage";

type ParsedRange = { kind: "none" } | { kind: "range"; range: ByteRange } | { kind: "unsatisfiable" };

/** Parses a single `bytes=start-[end]` or suffix `bytes=-N` range. */
function parseRange(header: string | null): ParsedRange {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return { kind: "none" };

  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: "unsatisfiable" };
    return { kind: "range", range: { suffix } };
  }

  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : undefined;
  if (!Number.isSafeInteger(start)) return { kind: "unsatisfiable" };
  if (end !== undefined && (!Number.isSafeInteger(end) || start > end)) return { kind: "unsatisfiable" };
  return { kind: "range", range: { start, end } };
}

export async function GET(request: Request, ctx: RouteContext<"/api/recordings/[id]/file">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorised", { status: 401 });

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });

  // Scoped to the owner, so another user's recording is indistinguishable from a missing one.
  const [recording] = await db
    .select({
      storageKey: recordings.storageKey,
      mimeType: recordings.mimeType,
      sizeBytes: recordings.sizeBytes,
    })
    .from(recordings)
    .where(and(eq(recordings.id, id), eq(recordings.userId, user.id)));
  if (!recording) return new Response("Not found", { status: 404 });

  const parsedRange = parseRange(request.headers.get("range"));
  const headers = new Headers({
    "Content-Type": recording.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });

  if (parsedRange.kind === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${recording.sizeBytes}`);
    return new Response(null, { status: 416, headers });
  }

  const range = parsedRange.kind === "range" ? parsedRange.range : undefined;

  try {
    const object = await getStorage().get(recording.storageKey, range);
    headers.set("Content-Length", String(object.end - object.start + 1));
    if (!range) return new Response(object.stream, { headers });

    headers.set("Content-Range", `bytes ${object.start}-${object.end}/${object.size}`);
    return new Response(object.stream, { status: 206, headers });
  } catch (err) {
    if (err instanceof RangeError) {
      if (!range) {
        return new Response("Not found", { status: 404, headers: { "X-Content-Type-Options": "nosniff" } });
      }
      headers.set("Content-Range", `bytes */${recording.sizeBytes}`);
      return new Response(null, { status: 416, headers });
    }
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return new Response("Not found", { status: 404 });
    throw err;
  }
}
