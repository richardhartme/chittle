// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConfirmDeleteForm } from "./confirm-delete-form";

afterEach(() => vi.restoreAllMocks());

describe("ConfirmDeleteForm", () => {
  it("asks for confirmation, submits hidden field when confirmed, and disables button while pending", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let resolveAction!: () => void;
    const action = vi.fn<(formData: FormData) => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          resolveAction = resolve;
        }),
    );

    const user = userEvent.setup();
    render(
      <ConfirmDeleteForm
        action={action}
        fieldName="recordingId"
        fieldValue="rec-1"
        confirmMessage="Delete this recording? You can't undo this."
        label="Delete recording"
        sectionLabel="Delete recording"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete recording" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled());
    expect(action).toHaveBeenCalledTimes(1);
    expect(action.mock.calls[0]?.[0].get("recordingId")).toBe("rec-1");

    resolveAction();
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete recording" })).toBeEnabled());
  });

  it("does not submit when the user cancels confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const action = vi.fn();
    const user = userEvent.setup();

    render(
      <ConfirmDeleteForm
        action={action}
        fieldName="storyId"
        fieldValue="story-1"
        confirmMessage="Delete this story? You can't undo this."
        label="Delete story"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete story" }));

    expect(action).not.toHaveBeenCalled();
  });
});
