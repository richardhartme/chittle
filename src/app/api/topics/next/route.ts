import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { requireJsonContentType } from "@/lib/http";
import { LlmAuthError, LlmRefusalError } from "@/lib/llm";
import { checkRateLimit, RateLimitError, rateLimitResponse } from "@/lib/rate-limit";
import { getTargetRole } from "@/lib/roles";
import { chooseTopic, nextTopic } from "@/lib/topics/next-topic";

const TOPIC_NEXT_LIMIT = 30;
const TOPIC_NEXT_WINDOW_MS = 60 * 1000;

const bodySchema = z.object(
  {
    category: z.string({ error: "A category is required" }).trim().min(1, "A category is required"),
    topicId: z.uuid({ error: "Invalid topic ID" }).optional(),
    targetRoleId: z.uuid({ error: "Invalid target role ID" }).optional(),
  },
  { error: "A category is required" },
);

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });

  const unsupported = requireJsonContentType(request);
  if (unsupported) return unsupported;

  const limit = checkRateLimit({
    key: `topic-next:user:${user.id}`,
    limit: TOPIC_NEXT_LIMIT,
    windowMs: TOPIC_NEXT_WINDOW_MS,
  });
  if (!limit.allowed) {
    return rateLimitResponse(limit, "Too many topic requests. Try again shortly.");
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });

  const { category, topicId, targetRoleId } = parsed.data;
  try {
    if (topicId) {
      const chosen = await chooseTopic(user.id, category, topicId);
      if (!chosen) return Response.json({ error: "That topic doesn't exist." }, { status: 404 });
      return Response.json({ topic: { id: chosen.id, text: chosen.text } });
    }

    let targetRole;
    if (targetRoleId) {
      targetRole = (await getTargetRole(user.id, targetRoleId)) ?? undefined;
      if (!targetRole) return Response.json({ error: "That target role doesn't exist." }, { status: 404 });
    }

    const result = await nextTopic(user.id, category, targetRole);
    switch (result.status) {
      case "category_not_found":
        return Response.json({ error: "That category doesn't exist." }, { status: 404 });
      case "target_role_not_found":
        return Response.json({ error: "That target role doesn't exist." }, { status: 404 });
      case "exhausted":
        return Response.json(
          { error: "You've seen every topic in this category. Choose one from the list to practise it again." },
          { status: 404 },
        );
      case "ok":
        return Response.json({ topic: { id: result.topic.id, text: result.topic.text } });
    }
  } catch (err) {
    if (err instanceof RateLimitError) {
      return rateLimitResponse(err.result, err.message);
    }
    if (err instanceof LlmAuthError || err instanceof LlmRefusalError) {
      return Response.json({ error: err.message }, { status: 502 });
    }
    console.error("Failed to pick a topic", err);
    return Response.json({ error: "Couldn't get a topic. Try again." }, { status: 500 });
  }
}
