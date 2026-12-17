import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { targetRoles, topics } from "@/db/schema";
import {
  createCategory,
  createCustomTopic,
  createSpeakerProfile,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";

import { canGenerateTopics, generateRoleTopics, generateTopics } from "./generate";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));

const create = vi.fn();
vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn(function (this: { messages: { create: typeof create } }) {
    this.messages = { create };
  }),
}));

const reply = (text: string) => ({ content: [{ type: "text", text }] });

beforeEach(async () => {
  await resetDb();
  create.mockReset();
  vi.mocked(Anthropic).mockClear();
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
  vi.stubEnv("TOPIC_MODEL", "test-model");
});

describe("canGenerateTopics", () => {
  it("is true only when an API key is configured", () => {
    expect(canGenerateTopics()).toBe(true);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(canGenerateTopics()).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe("generateTopics", () => {
  it("does nothing without an API key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const category = await createCategory("a");

    expect(await generateTopics(category)).toBe(0);
    expect(Anthropic).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("stores the generated topics as 'generated' in the category", async () => {
    const category = await createCategory("a", "Category A");
    create.mockResolvedValue(reply('["Describe your best day.", "Why do people travel?"]'));

    expect(await generateTopics(category)).toBe(2);

    const rows = await db.select().from(topics);
    expect(rows.map((r) => r.text).sort()).toEqual(["Describe your best day.", "Why do people travel?"]);
    expect(rows.every((r) => r.source === "generated" && r.categoryId === category.id)).toBe(true);
  });

  it("calls the configured model with the category name and an interview-question prompt", async () => {
    const category = await createCategory("a", "Category A");
    create.mockResolvedValue(reply('["Describe your best day."]'));

    await generateTopics(category);

    expect(Anthropic).toHaveBeenCalledWith({ apiKey: "sk-test" });
    const request = create.mock.calls[0][0];
    expect(request.model).toBe("test-model");
    expect(request.system).toMatch(/interview questions/i);
    expect(request.system).toMatch(/British English/i);
    expect(request.system).not.toMatch(/impromptu speaking/i);
    expect(request.messages[0].content).toContain("Category: Category A");
  });

  it("shows the model the existing topics so it can avoid repeats", async () => {
    const category = await createCategory("a");
    await createTopic(category.id, "Already here");
    create.mockResolvedValue(reply('["Something new entirely."]'));

    await generateTopics(category);

    expect(create.mock.calls[0][0].messages[0].content).toContain("- Already here");
  });

  it("only shows existing topics from the same category", async () => {
    const category = await createCategory("a");
    const other = await createCategory("b");
    await createTopic(other.id, "Other category topic");
    create.mockResolvedValue(reply('["Something new entirely."]'));

    await generateTopics(category);

    const prompt = create.mock.calls[0][0].messages[0].content;
    expect(prompt).not.toContain("Other category topic");
    expect(prompt).not.toContain("Do not repeat");
  });

  it("never shows the model anyone's custom topics", async () => {
    const category = await createCategory("a");
    await createCustomTopic((await createUser()).id, category.id, "Something private");
    create.mockResolvedValue(reply('["Something new entirely."]'));

    await generateTopics(category);

    const prompt = create.mock.calls[0][0].messages[0].content;
    expect(prompt).not.toContain("Something private");
    expect(prompt).not.toContain("Do not repeat");
  });

  it("can add a shared topic with the same text as a custom one", async () => {
    const category = await createCategory("a");
    await createCustomTopic((await createUser()).id, category.id, "Same words");
    create.mockResolvedValue(reply('["Same words"]'));

    expect(await generateTopics(category)).toBe(1);
  });

  it("skips duplicates of existing topics and counts only new rows", async () => {
    const category = await createCategory("a");
    await createTopic(category.id, "Duplicate topic text");
    create.mockResolvedValue(reply('["Duplicate topic text", "A genuinely new topic"]'));

    expect(await generateTopics(category)).toBe(1);
    expect(await db.select().from(topics)).toHaveLength(2);
  });

  it("joins multiple text blocks and ignores non-text blocks", async () => {
    const category = await createCategory("a");
    create.mockResolvedValue({
      content: [
        { type: "text", text: '["First topic here", ' },
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: '"Second topic here"]' },
      ],
    });

    expect(await generateTopics(category)).toBe(2);
  });

  it("rejects an unparseable reply and stores nothing", async () => {
    const category = await createCategory("a");
    create.mockResolvedValue(reply("I can't help with that."));

    await expect(generateTopics(category)).rejects.toThrow();
    expect(await db.select().from(topics)).toHaveLength(0);
  });

  it("propagates API errors", async () => {
    const category = await createCategory("a");
    create.mockRejectedValue(new Error("overloaded"));

    await expect(generateTopics(category)).rejects.toThrow("overloaded");
  });

  it("never shows the model anyone's private role-tailored topics", async () => {
    const user = await createUser();
    const category = await createCategory("a");
    const role = await createTargetRole(user.id);
    await db.insert(topics).values({
      categoryId: category.id,
      text: "Secret role question about Acme",
      source: "generated",
      userId: user.id,
      targetRoleId: role.id,
    });
    create.mockResolvedValue(reply('["A shared interview question."]'));

    await generateTopics(category);

    const prompt = create.mock.calls[0][0].messages[0].content;
    expect(prompt).not.toContain("Secret role question about Acme");
  });
});

describe("generateRoleTopics", () => {
  it("does nothing without a speaker API key, never falling back to the server key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-server-must-not-be-used");
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);

    expect(await generateRoleTopics(user.id, category, role, null, "")).toBe(0);
    expect(Anthropic).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("incorporates the Role Brief and optional Resume using the speaker's key and stores private user-owned topics", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-server-must-not-be-used");
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id, {
      title: "Staff Backend Engineer",
      company: "Monzo",
      seniorityLevel: "Staff",
      roleBrief: {
        seniorityLevel: "Staff",
        summary: "Leads multi-team payments reliability architecture.",
        competencies: [
          { competencyId: "ownership", barNote: "Owns cross-org incidents end to end." },
          { competencyId: "ambiguity", barNote: "Sets technical direction with incomplete requirements." },
        ],
      },
    });
    const profile = await createSpeakerProfile(user.id, "Built high-throughput ledger systems in Go and Postgres.");
    create.mockResolvedValue(
      reply(
        '["Tell me about a cross-org payments incident you owned.", "Describe a time you set direction on a ledger rewrite."]',
      ),
    );

    expect(await generateRoleTopics(user.id, category, role, profile, "sk-ant-user-byok")).toBe(2);
    expect(Anthropic).toHaveBeenCalledWith({ apiKey: "sk-ant-user-byok" });

    const request = create.mock.calls[0][0];
    const prompt = request.messages[0].content;
    expect(prompt).toContain("Category: Behavioural");
    expect(prompt).toContain("Staff Backend Engineer");
    expect(prompt).toContain("Monzo");
    expect(prompt).toContain("Leads multi-team payments reliability architecture.");
    expect(prompt).toContain("Ownership & Accountability");
    expect(prompt).toContain("Owns cross-org incidents end to end.");
    expect(prompt).toContain("Built high-throughput ledger systems in Go and Postgres.");

    const rows = await db.select().from(topics);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.source === "generated" && r.userId === user.id && r.targetRoleId === role.id)).toBe(
      true,
    );
  });

  it("falls back to the job description when the Target Role has no Role Brief", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id, {
      title: "Senior Frontend Engineer",
      company: null,
      seniorityLevel: "Senior",
      jobDescription: "Own design system accessibility and React performance.",
      roleBrief: null,
    });
    create.mockResolvedValue(reply('["Tell me about an accessibility challenge you solved."]'));

    expect(await generateRoleTopics(user.id, category, role, null, "sk-ant-user-byok")).toBe(1);

    const prompt = create.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain("Own design system accessibility and React performance.");
    expect(prompt).not.toContain("<speaker_background>");
  });

  it("never shows another user's private topics in the prompt", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const aliceRole = await createTargetRole(alice.id);
    await createCustomTopic(bob.id, category.id, "Bob's private question");
    await createCustomTopic(alice.id, category.id, "Alice's existing question");
    create.mockResolvedValue(reply('["A tailored question for Alice."]'));

    await generateRoleTopics(alice.id, category, aliceRole, null, "sk-ant-alice-byok");

    const prompt = create.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain("Alice's existing question");
    expect(prompt).not.toContain("Bob's private question");
  });

  it("detaches targetRoleId on private generated topics when the Target Role is deleted", async () => {
    const user = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const role = await createTargetRole(user.id);
    create.mockResolvedValue(reply('["Role-specific question."]'));

    await generateRoleTopics(user.id, category, role, null, "sk-ant-user-byok");
    await db.delete(targetRoles).where(eq(targetRoles.id, role.id));

    const [row] = await db.select().from(topics);
    expect(row.userId).toBe(user.id);
    expect(row.targetRoleId).toBeNull();
  });
});
