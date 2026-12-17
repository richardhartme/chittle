import { eq } from "drizzle-orm";
import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { targetRoles } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { createCategory, createRecording, createTargetRole, createTopic, createUser, db, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import LibraryPage from "./page";

let user: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

async function renderLibrary(searchParams: Record<string, string | string[] | undefined> = {}) {
  const { prelude } = await prerender(
    <LibraryPage params={Promise.resolve({})} searchParams={Promise.resolve(searchParams)} />,
  );
  return new Response(prelude).text();
}

describe("LibraryPage", () => {
  it("shows an interview-focused empty state when the speaker has no recordings", async () => {
    const html = await renderLibrary();

    expect(html).toContain("No interview recordings yet.");
    expect(html).toContain("Practise your first question.");
  });

  it("displays attached Target Roles on recordings and filters by Target Role or General interview", async () => {
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topicA = await createTopic(category.id, "Question for Staff role");
    const topicB = await createTopic(category.id, "Question for General interview");
    const staffRole = await createTargetRole(user.id, { title: "Staff Engineer", company: "Monzo" });
    const leadRole = await createTargetRole(user.id, { title: "Tech Lead", company: null });

    await createRecording(user.id, topicA.id, { targetRoleId: staffRole.id });
    await createRecording(user.id, topicB.id, { targetRoleId: null });

    const allHtml = await renderLibrary();
    expect(allHtml).toContain("Question for Staff role");
    expect(allHtml).toContain("Question for General interview");
    expect(allHtml).toContain("Staff Engineer · Monzo");
    expect(allHtml).toContain("All roles");
    expect(allHtml).toContain("General interview");
    expect(allHtml).toContain(`/library?role=${staffRole.id}`);
    expect(allHtml).toContain(`/library?role=${leadRole.id}`);

    const staffHtml = await renderLibrary({ role: staffRole.id });
    expect(staffHtml).toContain("Question for Staff role");
    expect(staffHtml).not.toContain("Question for General interview");

    const generalHtml = await renderLibrary({ role: "general" });
    expect(generalHtml).toContain("Question for General interview");
    expect(generalHtml).not.toContain("Question for Staff role");

    const emptyRoleHtml = await renderLibrary({ role: leadRole.id });
    expect(emptyRoleHtml).toContain("No recordings for this Target Role yet.");
    expect(emptyRoleHtml).not.toContain("Question for Staff role");
  });

  it("treats another user's Target Role filter as unknown and never leaks their recordings", async () => {
    const other = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const myTopic = await createTopic(category.id, "My recording topic");
    const theirTopic = await createTopic(category.id, "Other user's secret topic");
    const theirRole = await createTargetRole(other.id, { title: "Secret Role", company: "HiddenCo" });

    await createRecording(user.id, myTopic.id);
    await createRecording(other.id, theirTopic.id, { targetRoleId: theirRole.id });

    const html = await renderLibrary({ role: theirRole.id });
    expect(html).toContain("My recording topic");
    expect(html).not.toContain("Other user's secret topic");
    expect(html).not.toContain("Secret Role");
    expect(html).not.toContain("HiddenCo");
  });

  it("keeps a recording in the Library after its Target Role is deleted", async () => {
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Detached role recording");
    const role = await createTargetRole(user.id, { title: "Deleted Role", company: "OldCo" });
    await createRecording(user.id, topic.id, { targetRoleId: role.id });

    await db.delete(targetRoles).where(eq(targetRoles.id, role.id));

    const html = await renderLibrary();
    expect(html).toContain("Detached role recording");
    expect(html).not.toContain("Deleted Role");
  });
});
