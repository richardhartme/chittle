// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TargetRole } from "@/db/schema";

import { NewTargetRoleForm } from "./new-target-role-form";
import { ProfileForm } from "./profile-form";
import { TargetRoleCard } from "./target-role-card";

const mockSaveProfile = vi.fn();
const mockCreateTargetRole = vi.fn();
const mockUpdateTargetRole = vi.fn();
const mockUpdateRoleBrief = vi.fn();
const mockReextractRoleBrief = vi.fn();
const mockDeleteTargetRole = vi.fn();

vi.mock("./actions", () => ({
  saveProfileAction: (...args: unknown[]) => mockSaveProfile(...args),
  createTargetRoleAction: (...args: unknown[]) => mockCreateTargetRole(...args),
  updateTargetRoleAction: (...args: unknown[]) => mockUpdateTargetRole(...args),
  updateRoleBriefAction: (...args: unknown[]) => mockUpdateRoleBrief(...args),
  reextractRoleBriefAction: (...args: unknown[]) => mockReextractRoleBrief(...args),
  deleteTargetRoleAction: (...args: unknown[]) => mockDeleteTargetRole(...args),
}));

const sampleRole: TargetRole = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
  title: "Staff Platform Engineer",
  company: "Acme Corp",
  seniorityLevel: "Staff",
  jobDescription: "Own reliability and architecture across four squads.",
  roleBrief: {
    seniorityLevel: "Staff",
    summary: "Cross-squad technical leader owning architecture and reliability.",
    competencies: [
      { competencyId: "technical_depth", barNote: "Sets multi-quarter architecture with clear trade-offs." },
      { competencyId: "ownership", barNote: "Takes end-to-end accountability across four squads." },
    ],
  },
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

beforeEach(() => {
  mockSaveProfile.mockReset().mockResolvedValue({ saved: true });
  mockCreateTargetRole.mockReset().mockResolvedValue({ saved: true, roleId: sampleRole.id, extracted: true });
  mockUpdateTargetRole.mockReset().mockResolvedValue({ saved: true, extracted: false });
  mockUpdateRoleBrief.mockReset().mockResolvedValue({ saved: true });
  mockReextractRoleBrief.mockReset().mockResolvedValue({ saved: true, extracted: true });
  mockDeleteTargetRole.mockReset().mockResolvedValue(undefined);
});

describe("ProfileForm", () => {
  it("renders existing resume text, submits updates, and shows saved feedback", async () => {
    render(<ProfileForm initialResumeText="Senior engineer at Acme." />);

    const textarea = screen.getByLabelText(/resume \/ background/i);
    expect(textarea).toHaveValue("Senior engineer at Acme.");

    fireEvent.change(textarea, { target: { value: "Staff engineer leading platform reliability." } });
    fireEvent.click(screen.getByRole("button", { name: /save profile/i }));

    await waitFor(() => expect(screen.getByText(/profile saved/i)).toBeInTheDocument());
    const submitted = mockSaveProfile.mock.calls[0][1] as FormData;
    expect(submitted.get("resumeText")).toBe("Staff engineer leading platform reliability.");
  });
});

describe("NewTargetRoleForm", () => {
  it("shows extraction CTA when an Anthropic key is configured", async () => {
    render(<NewTargetRoleForm hasLlmKey={true} />);

    expect(screen.getByRole("button", { name: /save & extract role brief/i })).toBeInTheDocument();
    expect(screen.queryByText(/fill in the role brief manually/i)).not.toBeInTheDocument();
    expect(screen.getByText(/active ai provider key/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/job title/i), { target: { value: "Staff Engineer" } });
    fireEvent.change(screen.getByLabelText(/company/i), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText(/seniority level/i), { target: { value: "Staff" } });
    fireEvent.change(screen.getByLabelText(/job description/i), { target: { value: "Own platform architecture." } });
    fireEvent.click(screen.getByRole("button", { name: /save & extract role brief/i }));

    await waitFor(() => expect(mockCreateTargetRole).toHaveBeenCalledTimes(1));
    const submitted = mockCreateTargetRole.mock.calls[0][1] as FormData;
    expect(submitted.get("title")).toBe("Staff Engineer");
    expect(submitted.get("company")).toBe("Acme");
    expect(submitted.get("seniorityLevel")).toBe("Staff");
    expect(submitted.get("jobDescription")).toBe("Own platform architecture.");
  });

  it("shows no-key guidance and plain Save button when no Anthropic key is saved", () => {
    render(<NewTargetRoleForm hasLlmKey={false} />);

    expect(screen.getByRole("button", { name: "Save Target Role" })).toBeInTheDocument();
    expect(screen.getByText(/Anthropic or OpenAI key/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /account/i })).toHaveAttribute("href", "/account");
  });

  it("preserves entered values when validation fails and clears them after saving", async () => {
    mockCreateTargetRole.mockResolvedValueOnce({ error: "Job description is too short." });

    render(<NewTargetRoleForm hasLlmKey={false} />);
    const titleInput = screen.getByLabelText(/job title/i);
    const companyInput = screen.getByLabelText(/company/i);
    const seniorityInput = screen.getByLabelText(/seniority level/i);
    const jdInput = screen.getByLabelText(/job description/i);

    fireEvent.change(titleInput, { target: { value: "Staff Engineer" } });
    fireEvent.change(companyInput, { target: { value: "Acme" } });
    fireEvent.change(seniorityInput, { target: { value: "Staff" } });
    fireEvent.change(jdInput, { target: { value: "Short JD" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Target Role" }));

    await waitFor(() => expect(screen.getByText("Job description is too short.")).toBeInTheDocument());
    expect(titleInput).toHaveValue("Staff Engineer");
    expect(companyInput).toHaveValue("Acme");
    expect(seniorityInput).toHaveValue("Staff");
    expect(jdInput).toHaveValue("Short JD");

    // Subsequent successful save clears controlled inputs.
    mockCreateTargetRole.mockResolvedValueOnce({ saved: true, roleId: sampleRole.id, extracted: false });
    fireEvent.click(screen.getByRole("button", { name: "Save Target Role" }));

    await waitFor(() => expect(screen.getByText(/target role saved/i)).toBeInTheDocument());
    expect(titleInput).toHaveValue("");
    expect(companyInput).toHaveValue("");
    expect(seniorityInput).toHaveValue("");
    expect(jdInput).toHaveValue("");
  });

  it("displays an extraction warning returned by the server action", async () => {
    mockCreateTargetRole.mockResolvedValueOnce({
      saved: true,
      roleId: sampleRole.id,
      extracted: false,
      extractionError: "Saved the role, but couldn't extract the Role Brief.",
    });

    render(<NewTargetRoleForm hasLlmKey={true} />);
    fireEvent.change(screen.getByLabelText(/job title/i), { target: { value: "Staff Engineer" } });
    fireEvent.change(screen.getByLabelText(/seniority level/i), { target: { value: "Staff" } });
    fireEvent.change(screen.getByLabelText(/job description/i), { target: { value: "Own platform architecture." } });
    fireEvent.click(screen.getByRole("button", { name: /save & extract role brief/i }));

    await waitFor(() =>
      expect(screen.getByText(/saved the role, but couldn't extract the role brief/i)).toBeInTheDocument(),
    );
  });
});

describe("TargetRoleCard", () => {
  it("renders the Role Brief competencies with shared taxonomy labels and bar notes", () => {
    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);

    expect(screen.getByText("Staff Platform Engineer")).toBeInTheDocument();
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByText("Technical / Domain Depth")).toBeInTheDocument();
    expect(screen.getByText("Sets multi-quarter architecture with clear trade-offs.")).toBeInTheDocument();
    expect(screen.getByText("Ownership & Accountability")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /re-extract role brief/i })).toBeInTheDocument();
  });

  it("lets a speaker manually fill in a Role Brief when none exists (no Anthropic key)", async () => {
    const roleWithoutBrief: TargetRole = { ...sampleRole, roleBrief: null };
    render(<TargetRoleCard role={roleWithoutBrief} hasLlmKey={false} />);

    expect(screen.getByText(/no role brief yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /re-extract/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /fill in role brief manually/i }));

    // Select a competency from the shared taxonomy and enter a bar note
    fireEvent.click(screen.getByRole("button", { name: /add ownership & accountability/i }));
    const barNoteInput = screen.getByLabelText(/bar note for ownership & accountability/i);
    fireEvent.change(barNoteInput, { target: { value: "Drives cross-team delivery without hand-holding." } });

    fireEvent.click(screen.getByRole("button", { name: /save role brief/i }));

    await waitFor(() => expect(mockUpdateRoleBrief).toHaveBeenCalledTimes(1));
    expect(mockUpdateTargetRole).not.toHaveBeenCalled();
    const submitted = mockUpdateRoleBrief.mock.calls[0][1] as FormData;
    expect(submitted.get("roleId")).toBe(sampleRole.id);
    expect(submitted.get("title")).toBeNull();
    expect(JSON.parse(submitted.get("roleBrief") as string)).toEqual({
      seniorityLevel: "Staff",
      competencies: [{ competencyId: "ownership", barNote: "Drives cross-team delivery without hand-holding." }],
    });
  });

  it("lets a speaker edit an extracted Role Brief's bar note and summary via updateRoleBriefAction", async () => {
    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);

    fireEvent.click(screen.getByRole("button", { name: /edit role brief/i }));
    const noteInput = screen.getByLabelText(/bar note for technical \/ domain depth/i);
    expect(noteInput).not.toHaveAttribute("aria-label");

    // Competency chips expose aria-pressed.
    expect(screen.getByRole("button", { name: "Remove Technical / Domain Depth" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Add Conflict & Disagreement" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.change(noteInput, { target: { value: "Designs resilient distributed systems." } });
    fireEvent.click(screen.getByRole("button", { name: /save role brief/i }));

    await waitFor(() => expect(mockUpdateRoleBrief).toHaveBeenCalledTimes(1));
    expect(mockUpdateTargetRole).not.toHaveBeenCalled();
    const submitted = mockUpdateRoleBrief.mock.calls[0][1] as FormData;
    const savedBrief = JSON.parse(submitted.get("roleBrief") as string);
    expect(savedBrief.competencies[0]).toEqual({
      competencyId: "technical_depth",
      barNote: "Designs resilient distributed systems.",
    });
  });

  it("lets a speaker edit role details and trigger re-extraction when an Anthropic key is present", async () => {
    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);

    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));
    fireEvent.change(screen.getByLabelText(/job title/i), { target: { value: "Principal Platform Engineer" } });
    fireEvent.click(screen.getByRole("button", { name: /save & re-extract role brief/i }));

    await waitFor(() => expect(mockUpdateTargetRole).toHaveBeenCalledTimes(1));
    const submitted = mockUpdateTargetRole.mock.calls[0][1] as FormData;
    expect(submitted.get("title")).toBe("Principal Platform Engineer");
    expect(submitted.get("reextract")).toBe("1");
  });

  it("preserves edited details when updateTargetRoleAction returns a validation error", async () => {
    mockUpdateTargetRole.mockResolvedValueOnce({ error: "Enter a valid job description." });

    render(<TargetRoleCard role={sampleRole} hasLlmKey={false} />);
    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));

    const titleInput = screen.getByLabelText(/job title/i);
    const jdInput = screen.getByLabelText(/job description/i);
    fireEvent.change(titleInput, { target: { value: "Principal Platform Engineer" } });
    fireEvent.change(jdInput, { target: { value: "Updated JD details that must not be lost." } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(screen.getByText("Enter a valid job description.")).toBeInTheDocument());
    expect(titleInput).toHaveValue("Principal Platform Engineer");
    expect(jdInput).toHaveValue("Updated JD details that must not be lost.");
  });

  it("confirms before deleting a Target Role and disables the delete button while pending", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    render(<TargetRoleCard role={sampleRole} hasLlmKey={false} />);

    fireEvent.click(screen.getByRole("button", { name: /^delete$/i }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(mockDeleteTargetRole).not.toHaveBeenCalled();

    let resolveDelete!: () => void;
    mockDeleteTargetRole.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );
    confirmSpy.mockReturnValueOnce(true);

    fireEvent.click(screen.getByRole("button", { name: /^delete$/i }));
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("button", { name: /deleting/i })).toBeDisabled());

    resolveDelete();
    await waitFor(() => expect(mockDeleteTargetRole).toHaveBeenCalledTimes(1));
    confirmSpy.mockRestore();
  });

  it("clears stale extraction errors after a subsequent save or re-extract succeeds", async () => {
    mockReextractRoleBrief.mockResolvedValueOnce({
      saved: false,
      extracted: false,
      extractionError: "Anthropic timed out.",
    });

    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);
    fireEvent.click(screen.getByRole("button", { name: /re-extract role brief/i }));
    await waitFor(() => expect(screen.getByText("Anthropic timed out.")).toBeInTheDocument());

    // Subsequent plain save details succeeds -> stale extraction error must clear.
    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(mockUpdateTargetRole).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Anthropic timed out.")).not.toBeInTheDocument();
  });

  it("shows 'Saving…' only on plain save without changing 'Save & re-extract Role Brief' to 'Extracting…'", async () => {
    let resolveSave!: (value: { saved: boolean; extracted: boolean }) => void;
    mockUpdateTargetRole.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);
    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Save & re-extract Role Brief" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Extracting…" })).not.toBeInTheDocument();

    resolveSave({ saved: true, extracted: false });
    await waitFor(() => expect(screen.getByRole("button", { name: /edit details/i })).toBeInTheDocument());
  });

  it("displays an optimistic-lock conflict notice from updateTargetRoleAction and clears it on cancel or subsequent save", async () => {
    const conflictMessage =
      "This Target Role was updated while extracting the Role Brief. Your recent edits were kept — re-extract again if you still want to replace the brief.";
    mockUpdateTargetRole.mockResolvedValueOnce({
      saved: false,
      extracted: false,
      extractionError: conflictMessage,
    });

    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);
    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));

    const titleInput = screen.getByLabelText(/job title/i);
    fireEvent.change(titleInput, { target: { value: "Principal Platform Engineer" } });
    fireEvent.click(screen.getByRole("button", { name: /save & re-extract role brief/i }));

    await waitFor(() => expect(screen.getByText(conflictMessage)).toBeInTheDocument());
    expect(titleInput).toHaveValue("Principal Platform Engineer");

    // Cancelling and re-opening edit details clears the conflict notice.
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByText(conflictMessage)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));
    expect(screen.queryByText(conflictMessage)).not.toBeInTheDocument();

    // Another conflict followed by a successful save also clears the notice.
    mockUpdateTargetRole
      .mockResolvedValueOnce({ saved: false, extracted: false, extractionError: conflictMessage })
      .mockResolvedValueOnce({ saved: true, extracted: false });

    fireEvent.click(screen.getByRole("button", { name: /save & re-extract role brief/i }));
    await waitFor(() => expect(screen.getByText(conflictMessage)).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /edit details/i })).toBeInTheDocument());
    expect(screen.queryByText(conflictMessage)).not.toBeInTheDocument();
  });

  it("shows 'Saving…' rather than stale 'Extracting…' when submitting plainly after a failed re-extract", async () => {
    let resolveReextract!: (value: { saved: boolean; extracted: boolean; extractionError?: string }) => void;
    mockUpdateTargetRole.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReextract = resolve;
        }),
    );

    render(<TargetRoleCard role={sampleRole} hasLlmKey={true} />);
    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save & re-extract Role Brief" }));

    // While re-extracting, only the re-extract button shows "Extracting…".
    await waitFor(() => expect(screen.getByRole("button", { name: "Extracting…" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    resolveReextract({ saved: false, extracted: false, extractionError: "Conflict while extracting." });
    await waitFor(() => expect(screen.getByText("Conflict while extracting.")).toBeInTheDocument());

    // Now submit the form without clicking the re-extract button (e.g. pressing Enter in an input).
    let resolveSave!: (value: { saved: boolean; extracted: boolean }) => void;
    mockUpdateTargetRole.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    const form = screen.getByLabelText(/job title/i).closest("form")!;
    fireEvent.submit(form);

    await waitFor(() => expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Save & re-extract Role Brief" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Extracting…" })).not.toBeInTheDocument();

    const plainSubmitData = mockUpdateTargetRole.mock.calls[1][1] as FormData;
    expect(plainSubmitData.get("reextract")).toBeNull();

    resolveSave({ saved: true, extracted: false });
    await waitFor(() => expect(screen.getByRole("button", { name: /edit details/i })).toBeInTheDocument());
  });

  it("renders its own scoped seniority datalist when editing details and tolerates unknown persisted competency IDs", () => {
    const roleWithUnknownComp: TargetRole = {
      ...sampleRole,
      roleBrief: {
        seniorityLevel: "Staff",
        competencies: [
          {
            competencyId: "legacy_unknown" as unknown as "ownership",
            barNote: "Legacy bar note.",
          },
        ],
      },
    };

    const { container } = render(<TargetRoleCard role={roleWithUnknownComp} hasLlmKey={false} />);
    expect(screen.getByText("legacy_unknown")).toBeInTheDocument();
    expect(screen.getByText("Legacy bar note.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /edit details/i }));
    const seniorityInput = screen.getByLabelText(/seniority level/i);
    const listId = seniorityInput.getAttribute("list");
    expect(listId).toBeTruthy();
    expect(container.querySelector(`datalist[id="${listId}"]`)).toBeInTheDocument();
  });
});
