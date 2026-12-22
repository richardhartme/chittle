import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { requireJsonContentType } from "@/lib/http";
import { customTopicText } from "@/lib/practice";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { categoryTopics, createCustomTopic } from "@/lib/topics/next-topic";

const CUSTOM_TOPIC_LIMIT = 20;
const CUSTOM_TOPIC_WINDOW_MS = 10 * 60 * 1000;
const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" };

const createTopicSchema = z.object(
  {
    category: z.string({ error: "A category is required" }).trim().min(1, "A category is required"),
    text: z
      .string({
        error: (issue) =>
          issue.input === undefined ? "Write a topic of at least 3 characters." : "Topic text must be a string.",
      })
      .pipe(customTopicText),
  },
  { error: "A category is required" },
);

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401, headers: PRIVATE_NO_STORE });

  const category = new URL(request.url).searchParams.get("category")?.trim();
  if (!category) return Response.json({ error: "A category is required" }, { status: 400, headers: PRIVATE_NO_STORE });

  try {
    const listed = await categoryTopics(user.id, category);
    if (!listed) {
      return Response.json({ error: "That category doesn't exist." }, { status: 404, headers: PRIVATE_NO_STORE });
    }
    return Response.json(listed, { headers: PRIVATE_NO_STORE });
  } catch (err) {
    console.error("Failed to list topics", err);
    return Response.json({ error: "Couldn't load topics. Try again." }, { status: 500, headers: PRIVATE_NO_STORE });
  }
}

/** Saves a custom topic: one the user wrote, private to them. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });

  const unsupported = requireJsonContentType(request);
  if (unsupported) return unsupported;

  const limit = checkRateLimit({
    key: `custom-topic:user:${user.id}`,
    limit: CUSTOM_TOPIC_LIMIT,
    windowMs: CUSTOM_TOPIC_WINDOW_MS,
  });
  if (!limit.allowed) {
    return rateLimitResponse(limit, "Too many custom topics created. Try again shortly.");
  }

  const parsed = createTopicSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });

  const { category, text } = parsed.data;
  try {
    const topic = await createCustomTopic(user.id, category, text);
    if (!topic) return Response.json({ error: "That category doesn't exist." }, { status: 404 });
    return Response.json({ topic: { id: topic.id, text: topic.text } }, { status: 201 });
  } catch (err) {
    console.error("Failed to save a custom topic", err);
    return Response.json({ error: "Couldn't save your topic. Try again." }, { status: 500 });
  }
}
