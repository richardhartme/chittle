import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { targetRoles } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import {
  createAssessedRecording,
  createCategory,
  createRecording,
  createTargetRole,
  createTopic,
  createUser,
  db,
  resetDb,
} from "@/test/db";
import { renderServerComponent } from "@/test/dom";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));

import LibraryPage from "./page";

let user: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  await resetDb();
  user = await createUser();
  vi.mocked(requireUser).mockResolvedValue(user);
});

function renderLibrary(searchParams: Record<string, string | string[] | undefined> = {}) {
  return renderServerComponent(
    <LibraryPage params={Promise.resolve({})} searchParams={Promise.resolve(searchParams)} />,
  );
}

describe("LibraryPage", () => {
  it("shows an interview-focused empty state when the speaker has no recordings", async () => {
    const view = await renderLibrary();

    expect(view.getByText(/No interview recordings yet\./)).toBeTruthy();
    expect(view.getByRole("link", { name: "Practise your first question." }).getAttribute("href")).toBe("/practice");
  });

  it("displays attached Target Roles on recordings and filters by Target Role or General interview", async () => {
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topicA = await createTopic(category.id, "Question for Staff role");
    const topicB = await createTopic(category.id, "Question for General interview");
    const staffRole = await createTargetRole(user.id, { title: "Staff Engineer", company: "Monzo" });
    const leadRole = await createTargetRole(user.id, { title: "Tech Lead", company: null });

    await createRecording(user.id, topicA.id, { targetRoleId: staffRole.id });
    await createRecording(user.id, topicB.id, { targetRoleId: null });

    const allView = await renderLibrary();
    expect(allView.getByText("Question for Staff role")).toBeTruthy();
    expect(allView.getByText("Question for General interview")).toBeTruthy();
    expect(allView.getAllByText("Staff Engineer · Monzo").length).toBeGreaterThanOrEqual(1);
    expect(allView.getByRole("link", { name: "All roles" })).toBeTruthy();
    expect(allView.getByRole("link", { name: "General interview" })).toBeTruthy();
    expect(allView.getByRole("link", { name: "Staff Engineer · Monzo" }).getAttribute("href")).toBe(
      `/library?role=${staffRole.id}`,
    );
    expect(allView.getByRole("link", { name: "Tech Lead" }).getAttribute("href")).toBe(`/library?role=${leadRole.id}`);

    const staffView = await renderLibrary({ role: staffRole.id });
    expect(staffView.getByText("Question for Staff role")).toBeTruthy();
    expect(staffView.queryByText("Question for General interview")).toBeNull();

    const generalView = await renderLibrary({ role: "general" });
    expect(generalView.getByText("Question for General interview")).toBeTruthy();
    expect(generalView.queryByText("Question for Staff role")).toBeNull();

    const emptyRoleView = await renderLibrary({ role: leadRole.id });
    expect(emptyRoleView.getByText(/No recordings for this Target Role yet\./)).toBeTruthy();
    expect(emptyRoleView.queryByText("Question for Staff role")).toBeNull();
  });

  it("treats another user's Target Role filter as unknown and never leaks their recordings", async () => {
    const other = await createUser();
    const category = await createCategory("behavioural", "Behavioural", "star");
    const myTopic = await createTopic(category.id, "My recording topic");
    const theirTopic = await createTopic(category.id, "Other user's secret topic");
    const theirRole = await createTargetRole(other.id, { title: "Secret Role", company: "HiddenCo" });

    await createRecording(user.id, myTopic.id);
    await createRecording(other.id, theirTopic.id, { targetRoleId: theirRole.id });

    const view = await renderLibrary({ role: theirRole.id });
    expect(view.getByText("My recording topic")).toBeTruthy();
    expect(view.queryByText("Other user's secret topic")).toBeNull();
    expect(view.queryByText(/Secret Role/)).toBeNull();
    expect(view.queryByText(/HiddenCo/)).toBeNull();
  });

  it("keeps a recording in the Library after its Target Role is deleted", async () => {
    const category = await createCategory("behavioural", "Behavioural", "star");
    const topic = await createTopic(category.id, "Detached role recording");
    const role = await createTargetRole(user.id, { title: "Deleted Role", company: "OldCo" });
    await createRecording(user.id, topic.id, { targetRoleId: role.id });

    await db.delete(targetRoles).where(eq(targetRoles.id, role.id));

    const view = await renderLibrary();
    expect(view.getByText("Detached role recording")).toBeTruthy();
    expect(view.queryByText(/Deleted Role/)).toBeNull();
  });

  it("shows 'Assessment failed' for failed Assessments alongside other assessment statuses", async () => {
    const category = await createCategory("behavioural", "Behavioural", "star");
    const failedTopic = await createTopic(category.id, "Failed assessment question");
    const pendingTopic = await createTopic(category.id, "Pending assessment question");
    const doneTopic = await createTopic(category.id, "Done assessment question");
    const unassessedTopic = await createTopic(category.id, "Unassessed question");

    await createAssessedRecording(user.id, failedTopic.id, { status: "failed", error: "Provider error" });
    await createAssessedRecording(user.id, pendingTopic.id, { status: "pending" });
    await createAssessedRecording(user.id, doneTopic.id, { totalScore: 785 });
    await createRecording(user.id, unassessedTopic.id);

    const view = await renderLibrary();

    expect(view.getByText(/Assessment failed/)).toBeTruthy();
    expect(view.getByText(/Analysing…/)).toBeTruthy();
    expect(view.getByText(/785\/1000/)).toBeTruthy();
    expect(view.getByText(/Not assessed/)).toBeTruthy();
  });
});
