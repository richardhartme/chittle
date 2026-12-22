// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/account/actions", () => ({ deleteAccount: vi.fn() }));

import { deleteAccount } from "@/app/account/actions";

import { DeleteAccountForm } from "./delete-account-form";

beforeEach(() => vi.mocked(deleteAccount).mockReset());

describe("DeleteAccountForm", () => {
  it("submits the confirmation email and disables the button while deleting", async () => {
    let resolve!: () => void;
    vi.mocked(deleteAccount).mockReturnValue(new Promise<void>((r) => (resolve = r)) as never);
    const user = userEvent.setup();
    render(<DeleteAccountForm />);

    await user.type(screen.getByLabelText("Type your email address to confirm"), "me@example.com");
    const button = screen.getByRole("button", { name: "Delete my account" });
    expect(button).toBeEnabled();

    await user.click(button);

    const pendingButton = await screen.findByRole("button", { name: "Deleting…" });
    expect(pendingButton).toBeDisabled();

    // Double-clicking while pending does not fire a second submission.
    await user.click(pendingButton);
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deleteAccount).mock.calls[0][0].get("confirm")).toBe("me@example.com");

    resolve();
    expect(await screen.findByRole("button", { name: "Delete my account" })).toBeEnabled();
  });

  it("shows a confirmation mismatch error when confirmError is true", () => {
    render(<DeleteAccountForm confirmError />);
    expect(screen.getByText("That doesn't match your email address.")).toBeInTheDocument();
  });
});
