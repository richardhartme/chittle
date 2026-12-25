// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/library/actions", () => ({ assessRecording: vi.fn() }));

import { assessRecording } from "@/app/library/actions";
import { SCORING_VERSION } from "@/lib/assessment/version";

import { ReassessPanel } from "./reassess-panel";

beforeEach(() => vi.mocked(assessRecording).mockReset());

const ANTHROPIC_COST = "This re-runs the assessment on your Anthropic key and replaces the current results.";
const OPENAI_COST = "This re-runs the assessment on your OpenAI key and replaces the current results.";

describe("ReassessPanel", () => {
  it("explains the cost with the active provider name and re-assesses once confirmed", async () => {
    const user = userEvent.setup();
    render(
      <ReassessPanel recordingId="rec-1" scoringVersion={SCORING_VERSION} canReassess providerLabel="Anthropic" />,
    );
    expect(screen.queryByText(ANTHROPIC_COST)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Re-assess" }));
    expect(screen.getByText(ANTHROPIC_COST)).toBeInTheDocument();
    expect(assessRecording).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Re-assess" }));
    expect(assessRecording).toHaveBeenCalledTimes(1);
    expect(vi.mocked(assessRecording).mock.calls[0][0].get("recordingId")).toBe("rec-1");
  });

  it("names OpenAI in the confirmation when OpenAI is the speaker's active provider", async () => {
    const user = userEvent.setup();
    render(<ReassessPanel recordingId="rec-1" scoringVersion={SCORING_VERSION} canReassess providerLabel="OpenAI" />);

    await user.click(screen.getByRole("button", { name: "Re-assess" }));
    expect(screen.getByText(OPENAI_COST)).toBeInTheDocument();
  });

  it("goes back without re-assessing when cancelled", async () => {
    const user = userEvent.setup();
    render(
      <ReassessPanel recordingId="rec-1" scoringVersion={SCORING_VERSION} canReassess providerLabel="Anthropic" />,
    );

    await user.click(screen.getByRole("button", { name: "Re-assess" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByText(ANTHROPIC_COST)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-assess" })).toBeInTheDocument();
    expect(assessRecording).not.toHaveBeenCalled();
  });

  it("labels an assessment made with an older scoring version", () => {
    render(<ReassessPanel recordingId="rec-1" scoringVersion={SCORING_VERSION - 1} canReassess />);

    expect(screen.getByText("Assessed with an older scoring version")).toBeInTheDocument();
  });

  it("labels an assessment with no scoring version recorded as older", () => {
    render(<ReassessPanel recordingId="rec-1" scoringVersion={null} canReassess />);

    expect(screen.getByText("Assessed with an older scoring version")).toBeInTheDocument();
  });

  it("doesn't label an assessment made with the current scoring version", () => {
    render(<ReassessPanel recordingId="rec-1" scoringVersion={SCORING_VERSION} canReassess />);

    expect(screen.queryByText("Assessed with an older scoring version")).not.toBeInTheDocument();
  });

  it("still labels an older assessment, without the button, when the speaker has no provider keys", () => {
    render(<ReassessPanel recordingId="rec-1" scoringVersion={1} canReassess={false} />);

    expect(screen.getByText("Assessed with an older scoring version")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Re-assess" })).not.toBeInTheDocument();
  });

  it("disables the confirm button while re-assessment is being submitted", async () => {
    let resolveAssess!: () => void;
    vi.mocked(assessRecording).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveAssess = resolve;
        }),
    );

    const user = userEvent.setup();
    render(<ReassessPanel recordingId="rec-1" scoringVersion={SCORING_VERSION} canReassess />);

    await user.click(screen.getByRole("button", { name: "Re-assess" }));
    await user.click(screen.getByRole("button", { name: "Re-assess" }));

    await waitFor(() => expect(screen.getByRole("button", { name: /starting/i })).toBeDisabled());
    resolveAssess();
    await waitFor(() => expect(screen.getByRole("button", { name: "Re-assess" })).toBeEnabled());
  });
});
