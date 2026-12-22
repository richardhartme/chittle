// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/library/actions", () => ({ setFocusVote: vi.fn() }));

import { setFocusVote } from "@/app/library/actions";

import { FocusVoteToggles } from "./focus-vote";

beforeEach(() => vi.mocked(setFocusVote).mockReset().mockResolvedValue({ saved: true }));

const toggles = () => {
  const group = screen.getByRole("group", { name: "Cut the hedges" });
  return {
    up: within(group).getByRole("button", { name: "I want to work on this" }),
    down: within(group).getByRole("button", { name: "Not useful" }),
  };
};

describe("FocusVoteToggles", () => {
  it("reflects the stored vote", () => {
    render(<FocusVoteToggles recordingId="rec-1" area="Cut the hedges" vote="down" />);

    expect(toggles().up).toHaveAttribute("aria-pressed", "false");
    expect(toggles().down).toHaveAttribute("aria-pressed", "true");
  });

  it("votes, changes the vote, and clears it on a second click", async () => {
    const user = userEvent.setup();
    render(<FocusVoteToggles recordingId="rec-1" area="Cut the hedges" vote={null} />);
    expect(toggles().up).toHaveAttribute("aria-pressed", "false");

    await user.click(toggles().up);
    expect(toggles().up).toHaveAttribute("aria-pressed", "true");
    expect(setFocusVote).toHaveBeenLastCalledWith("rec-1", "Cut the hedges", "up");

    await user.click(toggles().down);
    expect(toggles().up).toHaveAttribute("aria-pressed", "false");
    expect(toggles().down).toHaveAttribute("aria-pressed", "true");
    expect(setFocusVote).toHaveBeenLastCalledWith("rec-1", "Cut the hedges", "down");

    await user.click(toggles().down);
    expect(toggles().down).toHaveAttribute("aria-pressed", "false");
    expect(setFocusVote).toHaveBeenLastCalledWith("rec-1", "Cut the hedges", null);
  });

  it("goes back to the stored vote and says so when saving fails", async () => {
    const user = userEvent.setup();
    vi.mocked(setFocusVote).mockResolvedValue({ error: "Couldn't save that vote." });
    render(<FocusVoteToggles recordingId="rec-1" area="Cut the hedges" vote="up" />);

    await user.click(toggles().down);

    expect(toggles().up).toHaveAttribute("aria-pressed", "true");
    expect(toggles().down).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save your vote");
  });

  it("keeps the latest vote when rapid clicks resolve out of order", async () => {
    let resolveFirst!: (value: { saved: true } | { error: string }) => void;
    let resolveSecond!: (value: { saved: true } | { error: string }) => void;
    vi.mocked(setFocusVote)
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockImplementationOnce(() => new Promise((r) => (resolveSecond = r)));

    const user = userEvent.setup();
    render(<FocusVoteToggles recordingId="rec-1" area="Cut the hedges" vote={null} />);

    await user.click(toggles().up);
    await user.click(toggles().down);

    // Second request resolves first, then first (stale) request resolves later.
    await act(async () => {
      resolveSecond({ saved: true });
    });
    await act(async () => {
      resolveFirst({ saved: true });
    });

    expect(toggles().up).toHaveAttribute("aria-pressed", "false");
    expect(toggles().down).toHaveAttribute("aria-pressed", "true");
  });

  it("synchronises local state when the vote prop updates from a refresh", () => {
    const { rerender } = render(<FocusVoteToggles recordingId="rec-1" area="Cut the hedges" vote="up" />);
    expect(toggles().up).toHaveAttribute("aria-pressed", "true");

    rerender(<FocusVoteToggles recordingId="rec-1" area="Cut the hedges" vote="down" />);
    expect(toggles().up).toHaveAttribute("aria-pressed", "false");
    expect(toggles().down).toHaveAttribute("aria-pressed", "true");
  });
});
