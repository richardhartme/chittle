import { vi } from "vitest";

import { judgementFixture } from "./judgement";

/**
 * A stand-in for the OpenAI SDK covering Responses streaming (`responses.stream`) and model listing
 * (`models.list`), keeping the SDK's real error classes. Use from a `vi.mock` factory:
 *
 *   vi.mock("openai", async (importOriginal) => (await import("@/test/openai")).openaiMock(importOriginal));
 *
 * `stream` replies with `judgementFixture()` and `listModels` resolves to `{ data: [] }` until told otherwise.
 */
export const stream = vi.fn();
export const listModels = vi.fn();
export const OpenAIMock = vi.fn(function (this: {
  responses: { stream: typeof stream };
  models: { list: typeof listModels };
}) {
  this.responses = { stream };
  this.models = { list: listModels };
});

export async function openaiMock(importOriginal: () => Promise<unknown>) {
  resetOpenAIMock();
  return {
    ...((await importOriginal()) as object),
    default: OpenAIMock,
  };
}

type Reply =
  | {
      reply: unknown;
      status: string;
      incomplete_details?: { reason?: string } | null;
      refusal?: string;
    }
  | { error: Error };

/** OpenAI's reply to every request not answered by a reply in turn. */
let fallback: Reply;
/** Replies for the next requests, in order. */
let inTurn: Reply[] = [];
/** The coach insights of a judgement just used for a scoring request, for the coach request after it. */
let coachInTurn: Reply[] = [];

const hasCoachInsights = (
  reply: Reply,
): reply is { reply: { coachInsights: unknown }; status: string; refusal?: string } =>
  "reply" in reply && typeof reply.reply === "object" && reply.reply !== null && "coachInsights" in reply.reply;

const coachOf = (reply: Reply): Reply =>
  hasCoachInsights(reply) ? { reply: reply.reply.coachInsights, status: reply.status, refusal: reply.refusal } : reply;

type StreamRequest = {
  text?: { format?: { schema?: { properties?: object } } };
};

/** Whether `request` is judging's request for the coach insights, which are asked for on their own. */
const isCoachRequest = (request: StreamRequest) => "howYouSaidIt" in (request.text?.format?.schema?.properties ?? {});

function respond(reply: Reply) {
  if ("error" in reply) return { finalResponse: () => Promise.reject(reply.error) };

  if (reply.refusal !== undefined) {
    return {
      finalResponse: async () => ({
        status: reply.status,
        output_text: "",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "refusal", refusal: reply.refusal }],
          },
        ],
      }),
    };
  }

  const text = typeof reply.reply === "string" ? reply.reply : JSON.stringify(reply.reply);
  return {
    finalResponse: async () => ({
      status: reply.status,
      incomplete_details: reply.incomplete_details ?? null,
      output_text: text,
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text }],
        },
      ],
    }),
  };
}

function streamImpl(request: StreamRequest) {
  if (isCoachRequest(request)) return respond(coachInTurn.shift() ?? coachOf(inTurn.shift() ?? fallback));
  const reply = inTurn.shift();
  if (!reply) return respond(fallback);
  if (hasCoachInsights(reply)) coachInTurn.push(coachOf(reply));
  return respond(reply);
}

/** Resets all OpenAI SDK spies and restores default streaming/model-listing behaviour. */
export function resetOpenAIMock() {
  OpenAIMock.mockClear();
  stream.mockReset().mockImplementation(streamImpl);
  listModels.mockReset().mockResolvedValue({ data: [] });
  openaiReplies(judgementFixture());
}

resetOpenAIMock();

/**
 * OpenAI's reply to every request, as the stream's final response. A judgement answers both of
 * judging's requests: the coach request gets its coach insights.
 */
export function openaiReplies(reply: unknown, status = "completed") {
  fallback = { reply, status };
  inTurn = [];
  coachInTurn = [];
}

export function openaiRefuses(refusal = "I cannot help with that request.") {
  fallback = { reply: "", status: "completed", refusal };
  inTurn = [];
  coachInTurn = [];
}

export function openaiIncomplete(reason = "max_output_tokens", partialText = "{") {
  fallback = { reply: partialText, status: "incomplete", incomplete_details: { reason } };
  inTurn = [];
  coachInTurn = [];
}

export function openaiFails(error: Error) {
  fallback = { error };
  inTurn = [];
  coachInTurn = [];
}

/**
 * OpenAI's replies to the next requests, one each, in order: a reply, or an `Error` for a request
 * that fails. A judgement answers both of judging's requests, as with `openaiReplies`. Later
 * requests get the reply set by `openaiReplies`.
 */
export function openaiRepliesInTurn(...replies: unknown[]) {
  for (const reply of replies) inTurn.push(reply instanceof Error ? { error: reply } : { reply, status: "completed" });
}
