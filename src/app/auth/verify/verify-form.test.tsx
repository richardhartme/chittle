// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/auth/actions", () => ({ verifyLoginLink: vi.fn() }));

import { verifyLoginLink } from "@/app/auth/actions";

import { VerifyForm } from "./verify-form";

beforeEach(() => vi.mocked(verifyLoginLink).mockReset());

describe("VerifyForm", () => {
  it("submits the hidden token and disables the button while signing in", async () => {
    let resolve!: () => void;
    vi.mocked(verifyLoginLink).mockReturnValue(new Promise<void>((r) => (resolve = r)) as never);
    const user = userEvent.setup();
    render(<VerifyForm token="magic-token-123" />);

    const button = screen.getByRole("button", { name: "Sign in to Chittle" });
    expect(button).toBeEnabled();

    await user.click(button);

    const pendingButton = await screen.findByRole("button", { name: "Signing in…" });
    expect(pendingButton).toBeDisabled();

    // Double-clicking while pending does not fire a second submission.
    await user.click(pendingButton);
    expect(verifyLoginLink).toHaveBeenCalledTimes(1);
    expect(vi.mocked(verifyLoginLink).mock.calls[0][0].get("token")).toBe("magic-token-123");

    resolve();
    expect(await screen.findByRole("button", { name: "Sign in to Chittle" })).toBeEnabled();
  });
});
