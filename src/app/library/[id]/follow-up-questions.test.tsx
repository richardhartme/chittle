// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/library/actions", () => ({ practiseFollowUp: vi.fn() }));

import { practiseFollowUp } from "@/app/library/actions";

import { FollowUpQuestionsCard } from "./follow-up-questions";

beforeEach(() => vi.mocked(practiseFollowUp).mockReset());

describe("FollowUpQuestionsCard", () => {
  it("renders each follow-up question with a Practise this follow-up action", () => {
    const questions = [
      "What measurable outcome proved the migration succeeded?",
      "Which trade-offs did you reject when designing the rollout?",
      "How did you align stakeholders who disagreed with your timeline?",
    ];
    render(<FollowUpQuestionsCard recordingId="rec-1" questions={questions} />);

    expect(screen.getByRole("region", { name: "Likely follow-up questions" })).toBeInTheDocument();
    for (const question of questions) {
      expect(screen.getByText(question)).toBeInTheDocument();
    }
    expect(screen.getAllByRole("button", { name: "Practise this follow-up" })).toHaveLength(3);
  });

  it("submits the recording ID and chosen follow-up question when clicked", async () => {
    const user = userEvent.setup();
    const questions = [
      "What measurable outcome proved the migration succeeded?",
      "Which trade-offs did you reject when designing the rollout?",
    ];
    render(<FollowUpQuestionsCard recordingId="rec-42" questions={questions} />);

    const buttons = screen.getAllByRole("button", { name: "Practise this follow-up" });
    await user.click(buttons[1]);

    expect(practiseFollowUp).toHaveBeenCalledTimes(1);
    const submitted = vi.mocked(practiseFollowUp).mock.calls[0][0];
    expect(submitted.get("recordingId")).toBe("rec-42");
    expect(submitted.get("question")).toBe("Which trade-offs did you reject when designing the rollout?");
  });

  it.each([
    ["undefined", undefined],
    ["empty", []],
  ] as const)("renders nothing when questions is %s", (_label, questions) => {
    const { container } = render(
      <FollowUpQuestionsCard recordingId="rec-1" questions={questions ? [...questions] : undefined} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
