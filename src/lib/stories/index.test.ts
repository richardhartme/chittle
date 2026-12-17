import { beforeEach, describe, expect, it, vi } from "vitest";

import { createUser, resetDb } from "@/test/db";

import { parseStoryFormData } from "./constants";

import { createStory, deleteStory, getStory, listStories, updateStory } from "./index";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));

beforeEach(async () => {
  await resetDb();
});

describe("parseStoryFormData", () => {
  const form = (fields: Record<string, string | string[]>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (Array.isArray(value)) {
        for (const item of value) data.append(key, item);
      } else {
        data.set(key, value);
      }
    }
    return data;
  };

  it("parses valid story fields, trims whitespace, and deduplicates competencies", () => {
    const result = parseStoryFormData(
      form({
        title: "  Migrating payments without downtime  ",
        situation: "  Legacy billing service hit peak load  ",
        task: "  Lead zero-downtime cutover  ",
        action: "  Built dual-write shadow verification  ",
        result: "  Cut p99 latency by 40%  ",
        competencies: ["ownership", "technical_depth", "ownership"],
        readiness: "practising",
      }),
    );

    expect(result).toEqual({
      success: true,
      data: {
        title: "Migrating payments without downtime",
        situation: "Legacy billing service hit peak load",
        task: "Lead zero-downtime cutover",
        action: "Built dual-write shadow verification",
        result: "Cut p99 latency by 40%",
        competencies: ["ownership", "technical_depth"],
        readiness: "practising",
      },
    });
  });

  it("defaults empty S/T/A/R notes, empty competencies, and draft readiness when omitted", () => {
    const result = parseStoryFormData(form({ title: "Incident command" }));

    expect(result).toEqual({
      success: true,
      data: {
        title: "Incident command",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      },
    });
  });

  it("rejects blank titles", () => {
    expect(parseStoryFormData(form({ title: "   " }))).toEqual({
      success: false,
      error: "Give your story a title.",
    });
  });

  it("rejects invalid competency IDs", () => {
    expect(
      parseStoryFormData(
        form({
          title: "Valid title",
          competencies: ["ownership", "not_a_real_competency"],
        }),
      ),
    ).toEqual({
      success: false,
      error: "Choose competencies from the list.",
    });
  });

  it("rejects invalid readiness values", () => {
    expect(
      parseStoryFormData(
        form({
          title: "Valid title",
          readiness: "shipped",
        }),
      ),
    ).toEqual({
      success: false,
      error: "Choose a valid readiness status.",
    });
  });
});

describe("stories store", () => {
  it("creates, retrieves, lists, updates, and deletes a speaker's stories", async () => {
    const user = await createUser();

    const created = await createStory(user.id, {
      title: "Launching self-serve onboarding",
      situation: "Enterprise sign-ups took 3 weeks",
      task: "Reduce activation time",
      action: "Designed guided setup flow",
      result: "Cut onboarding to 15 minutes",
      competencies: ["ownership", "impact"],
      readiness: "draft",
    });

    expect(created.userId).toBe(user.id);
    expect(created.title).toBe("Launching self-serve onboarding");
    expect(created.competencies).toEqual(["ownership", "impact"]);
    expect(created.readiness).toBe("draft");

    expect(await getStory(user.id, created.id)).toEqual(created);
    expect(await listStories(user.id)).toEqual([created]);

    const updated = await updateStory(user.id, created.id, {
      title: "Launching self-serve onboarding (v2)",
      situation: "Enterprise sign-ups took 3 weeks",
      task: "Cut activation time below 1 day",
      action: "Built guided flow and automated provisioning",
      result: "Cut onboarding to 15 minutes and lifted conversion 18%",
      competencies: ["ownership", "impact", "execution"],
      readiness: "ready",
    });

    expect(updated?.title).toBe("Launching self-serve onboarding (v2)");
    expect(updated?.competencies).toEqual(["ownership", "impact", "execution"]);
    expect(updated?.readiness).toBe("ready");
    expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());

    expect(await deleteStory(user.id, created.id)).toBe(true);
    expect(await getStory(user.id, created.id)).toBeNull();
    expect(await listStories(user.id)).toEqual([]);
  });

  it("isolates stories across users and rejects invalid UUIDs cleanly", async () => {
    const owner = await createUser("owner@example.com");
    const other = await createUser("other@example.com");

    const story = await createStory(owner.id, {
      title: "Private story",
      situation: "S",
      task: "T",
      action: "A",
      result: "R",
      competencies: ["conflict"],
      readiness: "practising",
    });

    expect(await listStories(other.id)).toEqual([]);
    expect(await getStory(other.id, story.id)).toBeNull();
    expect(
      await updateStory(other.id, story.id, {
        title: "Hijacked",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      }),
    ).toBeNull();
    expect(await deleteStory(other.id, story.id)).toBe(false);

    // Owner's story remains untouched.
    expect((await getStory(owner.id, story.id))?.title).toBe("Private story");

    // Non-UUID IDs return null/false rather than throwing a Postgres error.
    expect(await getStory(owner.id, "not-a-uuid")).toBeNull();
    expect(
      await updateStory(owner.id, "not-a-uuid", {
        title: "Nope",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      }),
    ).toBeNull();
    expect(await deleteStory(owner.id, "not-a-uuid")).toBe(false);
  });

  it("orders listed stories by most recently updated first", async () => {
    const user = await createUser();
    const first = await createStory(user.id, {
      title: "First story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await createStory(user.id, {
      title: "Second story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
    });

    expect((await listStories(user.id)).map((s) => s.id)).toEqual([second.id, first.id]);

    await new Promise((resolve) => setTimeout(resolve, 10));
    await updateStory(user.id, first.id, {
      title: "First story (edited)",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: ["leadership"],
      readiness: "practising",
    });

    expect((await listStories(user.id)).map((s) => s.id)).toEqual([first.id, second.id]);
  });
});
