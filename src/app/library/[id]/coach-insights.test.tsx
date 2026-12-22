// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CoachInsights } from "@/lib/assessment/score";

import { CoachInsightsCard } from "./coach-insights";

const insights: CoachInsights = {
  summary: "Lead with what you did; the result was buried at the end.",
  howYouSaidIt: ["You described the old system.", "You said you led the migration.", "You mentioned finishing early."],
  betterOrder: ["You led the migration.", "It finished two weeks early.", "The old system was slowing everyone down."],
  orderExplanation: "Lead with what you did, so the result lands straight after it.",
  tryOpeningWith: "I led the migration that finished two weeks early.",
  shorterWays: [
    {
      original: "So basically what happened was that we were kind of behind.",
      shorter: "We were behind.",
      savedWords: 8,
    },
  ],
  idealVersion: [
    { step: "Situation", text: "Our old billing system was slowing every release." },
    { step: "Task", text: "I was asked to lead its migration." },
    { step: "Action", text: "I split the work into weekly milestones." },
    { step: "Result", text: "We finished two weeks early." },
  ],
};

const card = () => screen.getByRole("button", { name: "Coach insights" });
const drawer = () => screen.getByRole("dialog", { name: "Coach insights" });
const section = (name: string) => within(drawer()).getByRole("region", { name });
const items = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("CoachInsightsCard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("has no card for an assessment without coach insights", () => {
    const { container } = render(<CoachInsightsCard topic="Tell me about a project" />);

    expect(screen.queryByRole("button", { name: "Coach insights" })).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the coach's summary on the card", () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);

    expect(card()).toHaveAccessibleDescription(insights.summary);
  });

  it("shows the suggested opening on the card of an assessment from before the summary", () => {
    render(<CoachInsightsCard insights={{ ...insights, summary: undefined }} topic="Tell me about a project" />);

    expect(card()).toHaveAccessibleDescription(
      "Try opening with: “I led the migration that finished two weeks early.”",
    );
  });

  it("opens the drawer with the summary under its heading", async () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);

    await userEvent.click(card());

    expect(within(drawer()).getByText(insights.summary!)).toBeInTheDocument();
    expect(within(drawer()).queryByText("Your own answer, reworked.")).not.toBeInTheDocument();
  });

  it("keeps the drawer's usual subheading for an assessment from before the summary", async () => {
    render(<CoachInsightsCard insights={{ ...insights, summary: undefined }} topic="Tell me about a project" />);

    await userEvent.click(card());

    expect(within(drawer()).getByText("Your own answer, reworked.")).toBeInTheDocument();
  });

  it("closes on Esc and from the close button, returning focus to the card", async () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);
    await userEvent.click(card());

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(card()).toHaveFocus();

    await userEvent.click(card());
    await userEvent.click(within(drawer()).getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(card()).toHaveFocus();
  });

  it("leaves out Shorter ways when none of the suggested sentences were spoken", async () => {
    render(<CoachInsightsCard insights={{ ...insights, shorterWays: [] }} topic="Tell me about a project" />);

    await userEvent.click(card());

    expect(within(drawer()).queryByRole("region", { name: "Shorter ways to say it" })).not.toBeInTheDocument();
  });

  it("opens a drawer with your order against a better order, and why", async () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);

    await userEvent.click(card());

    expect(items(within(section("Your order")).getByRole("list"))).toEqual(insights.howYouSaidIt);
    const better = section("Better order");
    expect(items(within(better).getByRole("list"))).toEqual(insights.betterOrder);
    expect(within(better).getByText(insights.orderExplanation)).toBeInTheDocument();
  });

  it("shows the suggested opening in quotes, and each shorter way with the words it saves", async () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);

    await userEvent.click(card());

    expect(section("Try opening with")).toHaveTextContent("“I led the migration that finished two weeks early.”");
    const [way] = within(section("Shorter ways to say it")).getAllByRole("listitem");
    expect(within(way).getByRole("deletion")).toHaveTextContent(
      "So basically what happened was that we were kind of behind.",
    );
    expect(way).toHaveTextContent("We were behind.");
    expect(way).toHaveTextContent("saved 8 words");
  });

  it("shows the ideal version as a collapsible block for each framework step", async () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);
    await userEvent.click(card());
    const ideal = section("Ideal version");

    const steps = within(ideal).getAllByRole("group");
    expect(steps.map((step) => step.querySelector("summary")?.textContent)).toEqual([
      "Situation",
      "Task",
      "Action",
      "Result",
    ]);
    expect(steps[2]).toHaveTextContent("I split the work into weekly milestones.");

    await userEvent.click(within(steps[2]).getByText("Action"));

    expect(steps[2]).not.toHaveAttribute("open");
  });

  it("downloads the coach insights as a Markdown file named after the topic", async () => {
    let blob: Blob | undefined;
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((b) => ((blob = b as Blob), "blob:coach-insights"));
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);
      await userEvent.click(card());

      await userEvent.click(within(drawer()).getByRole("button", { name: "Export as Markdown" }));

      const link = click.mock.contexts[0] as HTMLAnchorElement;
      expect(link.download).toBe("tell-me-about-a-project-coach-insights.md");
      expect(link.href).toBe("blob:coach-insights");
      expect(blob?.type).toBe("text/markdown;charset=utf-8");
      expect(await blob?.text()).toMatch(/^# Coach insights: Tell me about a project\n/);
      // Must not revoke synchronously at 0ms (breaks Safari/Firefox downloads).
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(revokeObjectURL).not.toHaveBeenCalled();
    } finally {
      click.mockRestore();
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });

  it("does not close when dragging a selection from inside the drawer onto the backdrop, but closes on a backdrop click", async () => {
    render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);
    await userEvent.click(card());

    const dialogEl = drawer();
    const heading = within(dialogEl).getByRole("heading", { name: "Coach insights" });

    // Drag starts inside content and finishes on the dialog backdrop.
    fireEvent.pointerDown(heading);
    fireEvent.click(dialogEl);
    expect(screen.getByRole("dialog", { name: "Coach insights" })).toBeInTheDocument();

    // Pointer starts and finishes on the backdrop itself.
    fireEvent.pointerDown(dialogEl);
    fireEvent.click(dialogEl);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("omits dangling aria-labelledby when closed and does not call showModal when already open", async () => {
    const { container } = render(<CoachInsightsCard insights={insights} topic="Tell me about a project" />);
    const dialogEl = container.querySelector("dialog")!;
    expect(dialogEl).not.toHaveAttribute("aria-labelledby");

    const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (
      this: HTMLDialogElement,
    ) {
      if (this.open) throw new DOMException("Already open", "InvalidStateError");
      this.setAttribute("open", "");
    });

    await userEvent.click(card());
    expect(dialogEl).toHaveAttribute("aria-labelledby", "coach-insights-title");
    expect(showModalSpy).toHaveBeenCalledTimes(1);

    // Calling open again while the dialog is still open must not throw InvalidStateError.
    fireEvent.click(card());
    expect(showModalSpy).toHaveBeenCalledTimes(1);
  });
});
