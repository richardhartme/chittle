import { getCurrentUser } from "@/lib/auth/session";
import { getRecordingAssessmentState } from "@/lib/recordings";

/** The recording's assessment status, polled by the results page while it's pending. */
export async function GET(_request: Request, ctx: RouteContext<"/api/recordings/[id]/assessment">) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });

  const { id } = await ctx.params;
  // Scoped to the owner, so another speaker's recording looks the same as a missing one.
  const state = await getRecordingAssessmentState(user.id, id);
  if (!state) return Response.json({ error: "Not found" }, { status: 404 });

  return Response.json(state, { headers: { "Cache-Control": "private, no-store" } });
}
