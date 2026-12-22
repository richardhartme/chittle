// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ScoreHistoryChart } from "./score-history-chart";

const scores = {
  substance: 120,
  structure: 130,
  conciseness: 100,
  confidence: 70,
  pronunciation: 90,
  fillerRate: 80,
  pace: 65,
};
const column = { recordingId: "rec-1", date: "3 Nov 2026", total: 655, scores };

describe("ScoreHistoryChart", () => {
  it("has a legend entry for each dimension when they're all stacked", () => {
    render(
      <ScoreHistoryChart
        view={{
          keys: ["substance", "structure", "conciseness", "confidence", "pronunciation", "fillerRate", "pace"],
          max: 1000,
          name: "Score",
        }}
        columns={[{ ...column, value: 655 }]}
      />,
    );

    const legend = screen.getByRole("list", { name: "Dimensions" });
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((item) => item.textContent?.trim()),
    ).toEqual(["Substance & Role Fit", "Shape", "Brevity", "Conviction", "Clarity", "Fluency", "Rhythm"]);
  });

  it("has a one-entry legend when Substance & Role Fit is selected", () => {
    render(
      <ScoreHistoryChart
        view={{ keys: ["substance"], max: 200, name: "Substance & Role Fit" }}
        columns={[{ ...column, value: 120 }]}
      />,
    );

    const legend = screen.getByRole("list", { name: "Dimensions" });
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((item) => item.textContent?.trim()),
    ).toEqual(["Substance & Role Fit"]);
  });

  it("has a one-entry legend when a single dimension is selected", () => {
    render(
      <ScoreHistoryChart view={{ keys: ["pace"], max: 100, name: "Rhythm" }} columns={[{ ...column, value: 65 }]} />,
    );

    const legend = screen.getByRole("list", { name: "Dimensions" });
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((item) => item.textContent?.trim()),
    ).toEqual(["Rhythm"]);
  });

  it("maintains a minimum clickable band width when many practices are shown", () => {
    const manyColumns = Array.from({ length: 60 }, (_, i) => ({
      ...column,
      recordingId: `rec-${i}`,
      date: `Day ${i + 1}`,
      value: 655,
    }));

    const { container } = render(
      <ScoreHistoryChart view={{ keys: ["pace"], max: 100, name: "Rhythm" }} columns={manyColumns} />,
    );

    const svg = container.querySelector("svg")!;
    expect(Number(svg.getAttribute("width"))).toBeGreaterThanOrEqual(60 * 24);
    const hitRects = container.querySelectorAll("rect.hit");
    expect(hitRects).toHaveLength(60);
    expect(Number(hitRects[0].getAttribute("width"))).toBeGreaterThanOrEqual(24);
  });

  it("renders a dash for null dimension scores in the table and skips bars without crashing", () => {
    render(
      <ScoreHistoryChart
        view={{ keys: ["substance"], max: 200, name: "Substance & Role Fit" }}
        columns={[{ ...column, scores: { ...scores, substance: null }, value: null }]}
      />,
    );

    const row = screen.getByRole("row", { name: /3 Nov 2026/ });
    expect(within(row).getByText("–")).toBeInTheDocument();
  });
});
