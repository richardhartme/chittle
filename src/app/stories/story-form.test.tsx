// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({
  createStoryAction: vi.fn(),
  updateStoryAction: vi.fn(),
}));

import type { Story } from "@/db/schema";

import { createStoryAction, updateStoryAction } from "./actions";
import { StoryForm } from "./story-form";

beforeEach(() => {
  vi.mocked(createStoryAction).mockReset();
  vi.mocked(updateStoryAction).mockReset();
});

describe("StoryForm", () => {
  it("submits title, S/T/A/R notes, selected competencies, and readiness in create mode", async () => {
    vi.mocked(createStoryAction).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<StoryForm mode="create" initialCompetencies={["ownership"]} />);

    expect(screen.getByLabelText("Ownership & Accountability")).toBeChecked();
    expect(screen.getByLabelText("Conflict & Disagreement")).not.toBeChecked();

    await user.type(screen.getByLabelText("Title"), "Scaling search indexing");
    await user.selectOptions(screen.getByLabelText("Readiness"), "practising");
    await user.click(screen.getByLabelText("Technical / Domain Depth"));
    await user.type(screen.getByLabelText("Situation"), "Search lag hit 12 minutes");
    await user.type(screen.getByLabelText("Task"), "Bring lag under 30 seconds");
    await user.type(screen.getByLabelText("Action"), "Partitioned workers by tenant");
    await user.type(screen.getByLabelText("Result"), "Reduced p95 lag to 8 seconds");
    await user.click(screen.getByRole("button", { name: "Create story" }));

    expect(createStoryAction).toHaveBeenCalledTimes(1);
    const formData = vi.mocked(createStoryAction).mock.calls[0][1];
    expect(formData.get("title")).toBe("Scaling search indexing");
    expect(formData.get("readiness")).toBe("practising");
    expect(formData.getAll("competencies")).toEqual(["ownership", "technical_depth"]);
    expect(formData.get("situation")).toBe("Search lag hit 12 minutes");
    expect(formData.get("task")).toBe("Bring lag under 30 seconds");
    expect(formData.get("action")).toBe("Partitioned workers by tenant");
    expect(formData.get("result")).toBe("Reduced p95 lag to 8 seconds");
  });

  it("populates existing fields, submits edits, and displays saved confirmation in edit mode", async () => {
    vi.mocked(updateStoryAction).mockResolvedValue({ saved: true });
    const user = userEvent.setup();
    const story: Story = {
      id: "11111111-1111-4111-8111-111111111111",
      userId: "22222222-2222-4222-8222-222222222222",
      title: "Original story",
      situation: "Initial S",
      task: "Initial T",
      action: "Initial A",
      result: "Initial R",
      competencies: ["conflict", "impact"],
      readiness: "ready",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-02T00:00:00Z"),
    };

    render(<StoryForm mode="edit" story={story} />);

    expect(screen.getByLabelText("Title")).toHaveValue("Original story");
    expect(screen.getByLabelText("Readiness")).toHaveValue("ready");
    expect(screen.getByLabelText("Conflict & Disagreement")).toBeChecked();
    expect(screen.getByLabelText("User & Business Impact")).toBeChecked();

    await user.clear(screen.getByLabelText("Title"));
    await user.type(screen.getByLabelText("Title"), "Refined story");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    const formData = vi.mocked(updateStoryAction).mock.calls[0][1];
    expect(formData.get("storyId")).toBe(story.id);
    expect(formData.get("title")).toBe("Refined story");
  });

  it("displays server validation errors without clearing the form", async () => {
    vi.mocked(createStoryAction).mockResolvedValue({ error: "Choose competencies from the list." });
    const user = userEvent.setup();
    render(<StoryForm mode="create" />);

    await user.type(screen.getByLabelText("Title"), "My story");
    await user.click(screen.getByRole("button", { name: "Create story" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Choose competencies from the list.");
    expect(screen.getByLabelText("Title")).toHaveValue("My story");
  });

  it("hides the Saved confirmation while a subsequent save is pending", async () => {
    let resolveSecondSave: (value: { saved: boolean }) => void = () => {};
    vi.mocked(updateStoryAction)
      .mockResolvedValueOnce({ saved: true })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondSave = resolve;
          }),
      );

    const user = userEvent.setup();
    const story: Story = {
      id: "11111111-1111-4111-8111-111111111111",
      userId: "22222222-2222-4222-8222-222222222222",
      title: "Original story",
      situation: "",
      task: "",
      action: "",
      result: "",
      competencies: [],
      readiness: "draft",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-02T00:00:00Z"),
    };

    render(<StoryForm mode="edit" story={story} />);

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Title"), " v2");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();

    resolveSecondSave({ saved: true });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("exposes competency descriptions to assistive technology instead of hiding them behind aria-label", () => {
    render(<StoryForm mode="create" />);

    const checkbox = screen.getByRole("checkbox", { name: "Ownership & Accountability" });
    expect(checkbox).not.toHaveAttribute("aria-label");
    expect(checkbox).toHaveAccessibleDescription(
      "Stepping up beyond your remit, taking responsibility for outcomes and following through.",
    );
  });
});
