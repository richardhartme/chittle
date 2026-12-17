// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/stories/actions", () => ({
  prepareStoryDraftAction: vi.fn(),
  promoteRecordingToStoryAction: vi.fn(),
}));

import { prepareStoryDraftAction, promoteRecordingToStoryAction } from "@/app/stories/actions";

import { SaveToStoryBank } from "./save-to-story-bank";

const RECORDING_ID = "11111111-1111-4111-8111-111111111111";
const STORY_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.mocked(prepareStoryDraftAction).mockReset();
  vi.mocked(promoteRecordingToStoryAction).mockReset();
});

describe("SaveToStoryBank", () => {
  it("links directly to the Story instead of showing Save to Story Bank when already linked", () => {
    render(<SaveToStoryBank recordingId={RECORDING_ID} story={{ id: STORY_ID, title: "Zero-downtime migration" }} />);

    expect(screen.queryByRole("button", { name: "Save to Story Bank" })).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Zero-downtime migration/ });
    expect(link).toHaveAttribute("href", `/stories/${STORY_ID}`);
  });

  it("prepares a pre-filled draft, lets the speaker review and edit fields, and submits with recordingId", async () => {
    vi.mocked(prepareStoryDraftAction).mockResolvedValue({
      draft: {
        title: "Resolved schema disagreement",
        situation: "- Two teams disagreed on ownership",
        task: "- Align both teams before Q4",
        action: "- Facilitated a trade-off review",
        result: "- Shipped on time with 40% fewer errors",
        competencies: ["conflict", "ownership"],
        readiness: "draft",
      },
    });
    vi.mocked(promoteRecordingToStoryAction).mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<SaveToStoryBank recordingId={RECORDING_ID} story={null} />);

    await user.click(screen.getByRole("button", { name: "Save to Story Bank" }));

    expect(prepareStoryDraftAction).toHaveBeenCalledWith(RECORDING_ID);
    const dialog = await screen.findByRole("dialog", { name: "Save to Story Bank" });

    expect(within(dialog).getByLabelText("Title")).toHaveValue("Resolved schema disagreement");
    expect(within(dialog).getByLabelText("Readiness")).toHaveValue("draft");
    expect(within(dialog).getByLabelText("Conflict & Disagreement")).toBeChecked();
    expect(within(dialog).getByLabelText("Ownership & Accountability")).toBeChecked();
    expect(within(dialog).getByLabelText("User & Business Impact")).not.toBeChecked();
    expect(within(dialog).getByLabelText("Situation")).toHaveValue("- Two teams disagreed on ownership");
    expect(within(dialog).getByLabelText("Task")).toHaveValue("- Align both teams before Q4");
    expect(within(dialog).getByLabelText("Action")).toHaveValue("- Facilitated a trade-off review");
    expect(within(dialog).getByLabelText("Result")).toHaveValue("- Shipped on time with 40% fewer errors");

    await user.clear(within(dialog).getByLabelText("Title"));
    await user.type(within(dialog).getByLabelText("Title"), "Payments schema alignment");
    await user.selectOptions(within(dialog).getByLabelText("Readiness"), "practising");
    await user.click(within(dialog).getByLabelText("User & Business Impact"));
    await user.click(within(dialog).getByLabelText("Ownership & Accountability"));
    await user.click(within(dialog).getByRole("button", { name: "Save to Story Bank" }));

    expect(promoteRecordingToStoryAction).toHaveBeenCalledTimes(1);
    const formData = vi.mocked(promoteRecordingToStoryAction).mock.calls[0][1];
    expect(formData.get("recordingId")).toBe(RECORDING_ID);
    expect(formData.get("title")).toBe("Payments schema alignment");
    expect(formData.get("readiness")).toBe("practising");
    expect(formData.getAll("competencies")).toEqual(["conflict", "impact"]);
    expect(formData.get("situation")).toBe("- Two teams disagreed on ownership");
    expect(formData.get("result")).toBe("- Shipped on time with 40% fewer errors");
  });

  it("shows an error alert when preparing the draft fails", async () => {
    vi.mocked(prepareStoryDraftAction).mockResolvedValue({ error: "Recording not found." });

    const user = userEvent.setup();
    render(<SaveToStoryBank recordingId={RECORDING_ID} story={null} />);

    await user.click(screen.getByRole("button", { name: "Save to Story Bank" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Recording not found.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("displays server validation errors inside the drawer without losing user edits", async () => {
    vi.mocked(prepareStoryDraftAction).mockResolvedValue({
      draft: {
        title: "Initial title",
        situation: "- Initial S",
        task: "",
        action: "",
        result: "",
        competencies: ["ownership"],
        readiness: "draft",
      },
    });
    vi.mocked(promoteRecordingToStoryAction).mockResolvedValue({ error: "Choose competencies from the list." });

    const user = userEvent.setup();
    render(<SaveToStoryBank recordingId={RECORDING_ID} story={null} />);

    await user.click(screen.getByRole("button", { name: "Save to Story Bank" }));
    const dialog = await screen.findByRole("dialog", { name: "Save to Story Bank" });

    await user.clear(within(dialog).getByLabelText("Title"));
    await user.type(within(dialog).getByLabelText("Title"), "Edited title");
    await user.click(within(dialog).getByRole("button", { name: "Save to Story Bank" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Choose competencies from the list.");
    expect(within(dialog).getByLabelText("Title")).toHaveValue("Edited title");
  });

  it("closes the drawer on Cancel and returns focus to the trigger button", async () => {
    vi.mocked(prepareStoryDraftAction).mockResolvedValue({
      draft: {
        title: "Draft title",
        situation: "",
        task: "",
        action: "",
        result: "",
        competencies: [],
        readiness: "draft",
      },
    });

    const user = userEvent.setup();
    render(<SaveToStoryBank recordingId={RECORDING_ID} story={null} />);

    const trigger = screen.getByRole("button", { name: "Save to Story Bank" });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Save to Story Bank" });

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
