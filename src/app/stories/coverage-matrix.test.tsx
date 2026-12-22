// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type { RoleBrief } from "@/lib/roles/types";
import { buildCompetencyCoverage, type CoverageStory } from "@/lib/stories/coverage";

import { CoverageMatrix, type CoverageRole } from "./coverage-matrix";

const ROLE_A_ID = "11111111-1111-4111-8111-111111111111";
const ROLE_B_ID = "22222222-2222-4222-8222-222222222222";

const staffBrief: RoleBrief = {
  seniorityLevel: "Staff",
  summary: "Lead cross-org technical initiatives.",
  competencies: [
    { competencyId: "ownership", barNote: "Owns multi-quarter outcomes end to end." },
    { competencyId: "conflict", barNote: "Aligns senior stakeholders through high-stakes disagreements." },
    { competencyId: "ambiguity", barNote: "Turns open-ended problems into crisp plans." },
  ],
};

const roles: CoverageRole[] = [
  {
    id: ROLE_A_ID,
    title: "Staff Engineer",
    company: "Acme",
    seniorityLevel: "Staff",
    roleBrief: staffBrief,
  },
  {
    id: ROLE_B_ID,
    title: "Engineering Manager",
    company: null,
    seniorityLevel: "Manager",
    roleBrief: null,
  },
];

const stories: CoverageStory[] = [
  {
    id: "story-1",
    title: "Cutting checkout latency in half",
    competencies: ["ownership", "impact"],
    readiness: "ready",
  },
  {
    id: "story-2",
    title: "Untangling legacy auth migration",
    competencies: ["ownership", "technical_depth"],
    readiness: "practising",
  },
];

beforeEach(() => {
  window.history.replaceState(null, "", "/stories");
});

describe("CoverageMatrix", () => {
  it("shows all 10 core competencies by default with matching stories and gap actions", () => {
    render(<CoverageMatrix stories={stories} targetRoles={roles} />);

    expect(screen.getByLabelText("Filter by Target Role")).toHaveValue("");
    expect(screen.getByText(/3 of 10 competencies covered/i)).toBeInTheDocument();

    const ownershipRow = screen.getByRole("region", { name: "Ownership & Accountability" });
    expect(ownershipRow).not.toHaveAttribute("data-gap", "true");
    expect(within(ownershipRow).getByRole("link", { name: /Cutting checkout latency in half/i })).toHaveAttribute(
      "href",
      "/stories/story-1",
    );
    expect(within(ownershipRow).getByRole("link", { name: /Untangling legacy auth migration/i })).toHaveAttribute(
      "href",
      "/stories/story-2",
    );
    expect(within(ownershipRow).queryByRole("link", { name: "Add a story" })).not.toBeInTheDocument();

    const conflictRow = screen.getByRole("region", { name: "Conflict & Disagreement" });
    expect(conflictRow).toHaveAttribute("data-gap", "true");
    expect(within(conflictRow).getByText(/Gap/i)).toBeInTheDocument();
    expect(within(conflictRow).getByRole("link", { name: "Add a story" })).toHaveAttribute(
      "href",
      "/stories/new?competency=conflict",
    );
    expect(within(conflictRow).getByRole("link", { name: "Practise a question" })).toHaveAttribute("href", "/practice");
  });

  it("filters by a Target Role to show its Role Brief competencies, bar notes, gaps, and role-linked actions", async () => {
    const user = userEvent.setup();
    render(<CoverageMatrix stories={stories} targetRoles={roles} />);

    await user.selectOptions(screen.getByLabelText("Filter by Target Role"), ROLE_A_ID);

    expect(window.location.search).toBe(`?role=${ROLE_A_ID}`);
    expect(screen.getByText(/1 of 3 competencies covered/i)).toBeInTheDocument();
    expect(screen.getByText("Lead cross-org technical initiatives.")).toBeInTheDocument();

    // Only the 3 Role Brief competencies are shown (e.g. Failure & Learning is hidden).
    expect(screen.queryByRole("region", { name: "Failure & Learning" })).not.toBeInTheDocument();

    const ownershipRow = screen.getByRole("region", { name: "Ownership & Accountability" });
    expect(ownershipRow).not.toHaveAttribute("data-gap", "true");
    expect(within(ownershipRow).getByText("Owns multi-quarter outcomes end to end.")).toBeInTheDocument();
    expect(within(ownershipRow).getByRole("link", { name: /Cutting checkout latency in half/i })).toBeInTheDocument();

    const conflictRow = screen.getByRole("region", { name: "Conflict & Disagreement" });
    expect(conflictRow).toHaveAttribute("data-gap", "true");
    expect(
      within(conflictRow).getByText("Aligns senior stakeholders through high-stakes disagreements."),
    ).toBeInTheDocument();
    expect(within(conflictRow).getByRole("link", { name: "Add a story" })).toHaveAttribute(
      "href",
      "/stories/new?competency=conflict",
    );
    expect(within(conflictRow).getByRole("link", { name: "Practise a question" })).toHaveAttribute(
      "href",
      `/practice?role=${ROLE_A_ID}`,
    );

    const ambiguityRow = screen.getByRole("region", { name: "Ambiguity & Trade-offs" });
    expect(ambiguityRow).toHaveAttribute("data-gap", "true");
    expect(within(ambiguityRow).getByRole("link", { name: "Add a story" })).toHaveAttribute(
      "href",
      "/stories/new?competency=ambiguity",
    );
    expect(within(ambiguityRow).getByRole("link", { name: "Practise a question" })).toHaveAttribute(
      "href",
      `/practice?role=${ROLE_A_ID}`,
    );

    // Switching back to "All core competencies" clears the role query param.
    await user.selectOptions(screen.getByLabelText("Filter by Target Role"), "");
    expect(window.location.search).toBe("");
    expect(screen.getByRole("region", { name: "Failure & Learning" })).toBeInTheDocument();
  });

  it("shows a helpful prompt when the selected Target Role has no Role Brief yet", async () => {
    const user = userEvent.setup();
    render(<CoverageMatrix stories={stories} targetRoles={roles} />);

    await user.selectOptions(screen.getByLabelText("Filter by Target Role"), ROLE_B_ID);

    expect(screen.getByText(/doesn't have a Role Brief yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Edit Target Roles/i })).toHaveAttribute("href", "/roles");
  });

  it("respects initialRoleId on first render", () => {
    render(<CoverageMatrix stories={stories} targetRoles={roles} initialRoleId={ROLE_A_ID} />);

    expect(screen.getByLabelText("Filter by Target Role")).toHaveValue(ROLE_A_ID);
    expect(screen.getByRole("option", { name: "Staff Engineer · Acme" })).toBeInTheDocument();
    expect(screen.getByText("Owns multi-quarter outcomes end to end.")).toBeInTheDocument();
  });

  it("renders takeCount and bestScore when present on matching stories", () => {
    const scoredStories: CoverageStory[] = [
      { ...stories[0], takeCount: 2, bestScore: 840 },
      { ...stories[1], takeCount: 1, bestScore: null },
    ];
    render(<CoverageMatrix stories={scoredStories} targetRoles={roles} />);

    const ownershipRow = screen.getByRole("region", { name: "Ownership & Accountability" });
    expect(within(ownershipRow).getByText("2 takes · Best 840/1000")).toBeInTheDocument();
    expect(within(ownershipRow).getByText("1 take")).toBeInTheDocument();
  });

  it("resets selected role state when re-keyed on soft navigation and uses initialMatrix until changed", async () => {
    const user = userEvent.setup();
    const initialMatrix = buildCompetencyCoverage(stories, staffBrief);
    const { rerender } = render(
      <CoverageMatrix
        key={ROLE_A_ID}
        stories={stories}
        targetRoles={roles}
        initialRoleId={ROLE_A_ID}
        initialMatrix={initialMatrix}
      />,
    );

    expect(screen.getByLabelText("Filter by Target Role")).toHaveValue(ROLE_A_ID);
    expect(screen.getByText("Owns multi-quarter outcomes end to end.")).toBeInTheDocument();

    rerender(
      <CoverageMatrix
        key={ROLE_B_ID}
        stories={stories}
        targetRoles={roles}
        initialRoleId={ROLE_B_ID}
        initialMatrix={buildCompetencyCoverage(stories, null)}
      />,
    );

    expect(screen.getByLabelText("Filter by Target Role")).toHaveValue(ROLE_B_ID);
    expect(screen.getByText(/doesn't have a Role Brief yet/i)).toBeInTheDocument();

    // Switching back interactively still recomputes coverage for the newly chosen role.
    await user.selectOptions(screen.getByLabelText("Filter by Target Role"), ROLE_A_ID);
    expect(screen.getByText("Owns multi-quarter outcomes end to end.")).toBeInTheDocument();
  });
});
