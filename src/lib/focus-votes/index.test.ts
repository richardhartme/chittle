import { beforeEach, describe, expect, it, vi } from "vitest";

import { createAssessedRecording, createCategory, createTopic, createUser, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));

import { focusVotesOn, saveFocusVote } from ".";

beforeEach(async () => {
  await resetDb();
});

describe("saveFocusVote and focusVotesOn", () => {
  it("handles malformed recording UUIDs cleanly without throwing database errors", async () => {
    const user = await createUser();

    expect(await saveFocusVote(user.id, "not-a-uuid", "Open with your point", "up")).toEqual({
      error: "That area to improve isn't in this assessment.",
    });
    expect(await focusVotesOn(user.id, "not-a-uuid")).toEqual({});
  });

  it("saves, updates, and clears a speaker's focus vote while isolating other speakers", async () => {
    const alice = await createUser("alice@example.com");
    const bob = await createUser("bob@example.com");
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Tell me about a mistake.");
    const recording = await createAssessedRecording(alice.id, topic.id, {
      areasToImprove: ["Open with your point", "Cut the hedges"],
    });

    expect(await saveFocusVote(alice.id, recording.id, "Open with your point", "up")).toEqual({ saved: true });
    expect(await focusVotesOn(alice.id, recording.id)).toEqual({ "Open with your point": "up" });

    // Bob cannot clear or alter Alice's vote.
    expect(await saveFocusVote(bob.id, recording.id, "Open with your point", null)).toEqual({
      error: "That area to improve isn't in this assessment.",
    });
    expect(await focusVotesOn(alice.id, recording.id)).toEqual({ "Open with your point": "up" });

    // Alice can clear her own vote.
    expect(await saveFocusVote(alice.id, recording.id, "Open with your point", null)).toEqual({ saved: true });
    expect(await focusVotesOn(alice.id, recording.id)).toEqual({});
  });
});
