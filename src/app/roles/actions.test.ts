import Anthropic, { AuthenticationError } from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deleteAccount } from "@/app/actions";
import { speakerProfiles, targetRoles } from "@/db/schema";
import {
  deleteTargetRole,
  getSpeakerProfile,
  getTargetRole,
  listTargetRoles,
  reextractTargetRoleBrief,
  updateTargetRole,
} from "@/lib/roles";
import type { RoleBrief } from "@/lib/roles/types";
import { signIn } from "@/test/auth";
import { claudeFails, claudeReplies, stream } from "@/test/claude";
import { createSpeakerProfile, createTargetRole, createUser, db, resetDb } from "@/test/db";
import { saveTestKeys } from "@/test/keys";
import { redirectedTo, refresh, resetNextMocks } from "@/test/next";
import { withTempStorage } from "@/test/storage";

import {
  createTargetRoleAction,
  deleteTargetRoleAction,
  reextractRoleBriefAction,
  saveProfileAction,
  updateTargetRoleAction,
} from "./actions";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("next/cache", async () => (await import("@/test/next")).cacheMock);
vi.mock("@anthropic-ai/sdk", async (importOriginal) => (await import("@/test/claude")).anthropicMock(importOriginal));

withTempStorage();

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const extractedBrief: RoleBrief = {
  seniorityLevel: "Staff",
  summary: "Cross-squad technical leader raising reliability and architecture standards.",
  competencies: [
    { competencyId: "technical_depth", barNote: "Sets multi-quarter architecture with clear trade-offs." },
    { competencyId: "ownership", barNote: "Owns outcomes across multiple squads end to end." },
    { competencyId: "ambiguity", barNote: "Turns open-ended problems into crisp options." },
    { competencyId: "collaboration", barNote: "Aligns partner teams without formal authority." },
  ],
};

beforeEach(async () => {
  await resetDb();
  resetNextMocks();
  stream.mockClear();
  vi.mocked(Anthropic).mockClear();
  claudeReplies(extractedBrief);
});

afterEach(() => vi.restoreAllMocks());

describe("saveProfileAction", () => {
  it("redirects to /login when signed out", async () => {
    expect(await redirectedTo(() => saveProfileAction(undefined, form({ resumeText: "CV" })))).toBe("/login");
  });

  it("saves and updates a single reusable Resume / Background private to the speaker", async () => {
    const alice = await signIn("alice@example.com");

    const first = await saveProfileAction(undefined, form({ resumeText: "  Staff engineer at Acme.  " }));
    expect(first).toEqual({ saved: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect((await getSpeakerProfile(alice.id))?.resumeText).toBe("Staff engineer at Acme.");

    const second = await saveProfileAction(undefined, form({ resumeText: "Principal engineer at Beta." }));
    expect(second).toEqual({ saved: true });
    expect((await getSpeakerProfile(alice.id))?.resumeText).toBe("Principal engineer at Beta.");
    expect(await db.select().from(speakerProfiles)).toHaveLength(1);

    // Clearing the resume succeeds
    const cleared = await saveProfileAction(undefined, form({ resumeText: "   " }));
    expect(cleared).toEqual({ saved: true });
    expect((await getSpeakerProfile(alice.id))?.resumeText).toBe("");
  });

  it("keeps profiles isolated between speakers", async () => {
    const bob = await createUser("bob@example.com");
    await createSpeakerProfile(bob.id, "Bob's private resume");

    const alice = await signIn("alice@example.com");
    await saveProfileAction(undefined, form({ resumeText: "Alice's private resume" }));

    expect((await getSpeakerProfile(alice.id))?.resumeText).toBe("Alice's private resume");
    expect((await getSpeakerProfile(bob.id))?.resumeText).toBe("Bob's private resume");
  });
});

describe("createTargetRoleAction", () => {
  it("redirects to /login when signed out", async () => {
    expect(
      await redirectedTo(() =>
        createTargetRoleAction(
          undefined,
          form({ title: "Staff Engineer", seniorityLevel: "Staff", jobDescription: "Own architecture." }),
        ),
      ),
    ).toBe("/login");
  });

  it("extracts and stores a Role Brief using the speaker's Anthropic key when configured", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-server-should-not-be-used");
    const alice = await signIn("alice@example.com");
    await saveTestKeys(alice.id, { anthropic: "sk-ant-alice-byok" });

    const result = await createTargetRoleAction(
      undefined,
      form({
        title: "Staff Platform Engineer",
        company: "Acme Corp",
        seniorityLevel: "Staff",
        jobDescription: "Lead platform architecture across four squads.",
      }),
    );

    expect(result).toEqual({ saved: true, roleId: expect.any(String), extracted: true });
    expect(Anthropic).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-ant-alice-byok" }));
    expect(refresh).toHaveBeenCalledTimes(1);

    const roles = await listTargetRoles(alice.id);
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({
      title: "Staff Platform Engineer",
      company: "Acme Corp",
      seniorityLevel: "Staff",
      jobDescription: "Lead platform architecture across four squads.",
      roleBrief: extractedBrief,
    });
  });

  it("succeeds without an Anthropic key, never falling back to a server key, and allows manual Role Brief entry", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-server-must-never-be-used");
    const alice = await signIn("alice@example.com");

    // 1. Create without a brief or key -> succeeds with null brief and zero Claude calls
    const first = await createTargetRoleAction(
      undefined,
      form({
        title: "Senior Product Engineer",
        company: "",
        seniorityLevel: "Senior",
        jobDescription: "Build customer-facing billing flows.",
      }),
    );
    expect(first).toEqual({ saved: true, roleId: expect.any(String), extracted: false });
    expect(Anthropic).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();

    const firstRole = await getTargetRole(alice.id, first!.roleId!);
    expect(firstRole?.company).toBeNull();
    expect(firstRole?.roleBrief).toBeNull();

    // 2. Create with a manual Role Brief and no key -> stores the manual brief
    const manualBrief: RoleBrief = {
      seniorityLevel: "Senior",
      competencies: [
        { competencyId: "impact", barNote: "Ships revenue-moving billing features with clear metrics." },
        { competencyId: "ownership", barNote: "Drives ambiguous projects from scoping to rollout." },
      ],
    };
    const second = await createTargetRoleAction(
      undefined,
      form({
        title: "Senior Frontend Engineer",
        company: "Beta",
        seniorityLevel: "Senior",
        jobDescription: "Own design systems and accessibility.",
        roleBrief: JSON.stringify(manualBrief),
      }),
    );
    expect(second).toEqual({ saved: true, roleId: expect.any(String), extracted: false });
    expect(Anthropic).not.toHaveBeenCalled();

    const secondRole = await getTargetRole(alice.id, second!.roleId!);
    expect(secondRole?.roleBrief).toEqual(manualBrief);
    expect(await listTargetRoles(alice.id)).toHaveLength(2);
  });

  it("saves the Target Role and returns a safe warning when Claude extraction fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const alice = await signIn("alice@example.com");
    await saveTestKeys(alice.id, { anthropic: "sk-ant-secret-key-9999" });
    claudeFails(new AuthenticationError(401, undefined, "invalid key sk-ant-secret-key-9999", new Headers()));

    const result = await createTargetRoleAction(
      undefined,
      form({
        title: "Staff Engineer",
        seniorityLevel: "Staff",
        jobDescription: "Own core reliability.",
      }),
    );

    expect(result).toMatchObject({
      saved: true,
      roleId: expect.any(String),
      extracted: false,
      extractionError: expect.stringMatching(/couldn't extract/i),
    });
    expect(result?.extractionError).not.toContain("sk-ant-secret-key-9999");
    expect(consoleError).toHaveBeenCalled();
    expect(await listTargetRoles(alice.id)).toHaveLength(1);
    expect((await listTargetRoles(alice.id))[0].roleBrief).toBeNull();
  });

  it("rejects invalid role fields and invalid manual Role Brief taxonomy IDs", async () => {
    await signIn("alice@example.com");

    expect(
      await createTargetRoleAction(undefined, form({ title: "", seniorityLevel: "Senior", jobDescription: "Details" })),
    ).toEqual({ error: "Enter a job title." });

    expect(
      await createTargetRoleAction(
        undefined,
        form({ title: "Engineer", seniorityLevel: "", jobDescription: "Details" }),
      ),
    ).toEqual({ error: "Enter a seniority level." });

    expect(
      await createTargetRoleAction(
        undefined,
        form({ title: "Engineer", seniorityLevel: "Senior", jobDescription: "" }),
      ),
    ).toEqual({ error: "Paste a job description." });

    const badBrief = await createTargetRoleAction(
      undefined,
      form({
        title: "Engineer",
        seniorityLevel: "Senior",
        jobDescription: "Details",
        roleBrief: JSON.stringify({
          seniorityLevel: "Senior",
          competencies: [{ competencyId: "not_a_real_competency", barNote: "Invalid" }],
        }),
      }),
    );
    expect(badBrief).toEqual({ error: expect.any(String) });
    expect(await db.select().from(targetRoles)).toHaveLength(0);
  });
});

describe("updateTargetRoleAction & reextractRoleBriefAction", () => {
  it("updates role details and manually edited Role Brief fields", async () => {
    const alice = await signIn("alice@example.com");
    const role = await createTargetRole(alice.id, { roleBrief: extractedBrief });

    const editedBrief: RoleBrief = {
      seniorityLevel: "Principal",
      summary: "Company-wide technical strategy.",
      competencies: [
        { competencyId: "leadership", barNote: "Shapes engineering strategy across the organisation." },
        { competencyId: "conflict", barNote: "Resolves executive-level architectural deadlocks." },
      ],
    };

    const result = await updateTargetRoleAction(
      undefined,
      form({
        roleId: role.id,
        title: "Principal Engineer",
        company: "Acme Global",
        seniorityLevel: "Principal",
        jobDescription: "Updated JD text.",
        roleBrief: JSON.stringify(editedBrief),
      }),
    );

    expect(result).toEqual({ saved: true, extracted: false });
    const updated = await getTargetRole(alice.id, role.id);
    expect(updated).toMatchObject({
      title: "Principal Engineer",
      company: "Acme Global",
      seniorityLevel: "Principal",
      jobDescription: "Updated JD text.",
      roleBrief: editedBrief,
    });
  });

  it("re-extracts the Role Brief after editing the job description when requested", async () => {
    const alice = await signIn("alice@example.com");
    await saveTestKeys(alice.id, { anthropic: "sk-ant-alice-reextract" });
    const role = await createTargetRole(alice.id, {
      title: "Senior Engineer",
      seniorityLevel: "Senior",
      jobDescription: "Old JD",
      roleBrief: null,
    });

    const refreshedBrief: RoleBrief = {
      seniorityLevel: "Staff",
      summary: "Refreshed summary from updated JD.",
      competencies: [
        { competencyId: "execution", barNote: "Delivers critical migrations on time." },
        { competencyId: "failure", barNote: "Leads blameless postmortems and structural fixes." },
        { competencyId: "growth", barNote: "Mentors senior engineers across teams." },
        { competencyId: "impact", barNote: "Ties technical investments to measurable business metrics." },
      ],
    };
    claudeReplies(refreshedBrief);

    const result = await updateTargetRoleAction(
      undefined,
      form({
        roleId: role.id,
        title: "Staff Engineer",
        company: "Acme",
        seniorityLevel: "Staff",
        jobDescription: "New JD emphasising migrations and mentoring.",
        reextract: "1",
      }),
    );

    expect(result).toEqual({ saved: true, extracted: true });
    expect((await getTargetRole(alice.id, role.id))?.roleBrief).toEqual(refreshedBrief);
  });

  it("reextractRoleBriefAction preserves existing Role Brief when no Anthropic key is saved", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-server-ignored");
    const alice = await signIn("alice@example.com");
    const role = await createTargetRole(alice.id, { roleBrief: extractedBrief });

    const result = await reextractRoleBriefAction(undefined, form({ roleId: role.id }));

    expect(result).toMatchObject({
      saved: false,
      extracted: false,
      extractionError: expect.stringMatching(/Anthropic key/i),
    });
    expect(Anthropic).not.toHaveBeenCalled();
    expect((await getTargetRole(alice.id, role.id))?.roleBrief).toEqual(extractedBrief);
  });

  it("enforces strict cross-user ownership isolation on read, update, re-extract, and delete", async () => {
    const owner = await createUser("owner@example.com");
    const ownerRole = await createTargetRole(owner.id, {
      title: "Owner Secret Role",
      roleBrief: extractedBrief,
    });

    const attacker = await signIn("attacker@example.com");
    await saveTestKeys(attacker.id, { anthropic: "sk-ant-attacker" });

    expect(await getTargetRole(attacker.id, ownerRole.id)).toBeNull();
    expect(await listTargetRoles(attacker.id)).toEqual([]);

    const updateRes = await updateTargetRoleAction(
      undefined,
      form({
        roleId: ownerRole.id,
        title: "Hijacked",
        seniorityLevel: "Staff",
        jobDescription: "Hijacked JD",
      }),
    );
    expect(updateRes).toEqual({ error: "Target Role not found." });

    const reextractRes = await reextractRoleBriefAction(undefined, form({ roleId: ownerRole.id }));
    expect(reextractRes).toEqual({ error: "Target Role not found." });
    expect(Anthropic).not.toHaveBeenCalled();

    await deleteTargetRoleAction(form({ roleId: ownerRole.id }));

    // Owner's role is completely untouched
    const stillThere = await getTargetRole(owner.id, ownerRole.id);
    expect(stillThere?.title).toBe("Owner Secret Role");
    expect(stillThere?.roleBrief).toEqual(extractedBrief);
  });
});

describe("deleteTargetRoleAction & account deletion cascade", () => {
  it("deletes the signed-in speaker's Target Role", async () => {
    const alice = await signIn("alice@example.com");
    const role = await createTargetRole(alice.id);

    await deleteTargetRoleAction(form({ roleId: role.id }));

    expect(await getTargetRole(alice.id, role.id)).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("cascades speaker profile and target roles when deleting an account", async () => {
    const alice = await signIn("alice@example.com");
    await createSpeakerProfile(alice.id, "Alice resume");
    await createTargetRole(alice.id, { title: "Alice Role" });

    expect(await redirectedTo(() => deleteAccount(form({ confirm: alice.email })))).toBe("/");

    expect(await db.select().from(speakerProfiles).where(eq(speakerProfiles.userId, alice.id))).toHaveLength(0);
    expect(await db.select().from(targetRoles).where(eq(targetRoles.userId, alice.id))).toHaveLength(0);
  });

  it("returns null or false cleanly when role helpers receive an invalid UUID", async () => {
    const alice = await createUser("alice@example.com");

    expect(await getTargetRole(alice.id, "not-a-uuid")).toBeNull();
    expect(
      await updateTargetRole(alice.id, "not-a-uuid", {
        title: "Staff Engineer",
        company: null,
        seniorityLevel: "Staff",
        jobDescription: "Own reliability.",
      }),
    ).toBeNull();
    expect(await reextractTargetRoleBrief(alice.id, "not-a-uuid")).toBeNull();
    expect(await deleteTargetRole(alice.id, "not-a-uuid")).toBe(false);
  });
});
