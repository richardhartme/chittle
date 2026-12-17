// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BarSignalCard } from "./bar-signal";

describe("BarSignalCard", () => {
  it.each([
    ["exceeds_bar", "Exceeds bar"],
    ["meets_bar", "Meets bar"],
    ["below_bar", "Below bar"],
  ] as const)("renders %s as %s with its rationale", (signal, label) => {
    render(
      <BarSignalCard
        signal={signal}
        rationale="Clear ownership and concrete latency numbers."
        targetRole="Staff Platform Engineer · Acme"
      />,
    );

    expect(screen.getByRole("region", { name: "Interviewer bar signal" })).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText("Clear ownership and concrete latency numbers.")).toBeInTheDocument();
    expect(screen.getByText(/Calibrated to Staff Platform Engineer · Acme/)).toBeInTheDocument();
  });

  it("labels the calibration as general interview bar when no Target Role is attached", () => {
    render(<BarSignalCard signal="meets_bar" rationale="Solid STAR structure and clear outcome." />);

    expect(screen.getByText("General interview bar")).toBeInTheDocument();
  });

  it("renders nothing when no signal is present", () => {
    const { container } = render(<BarSignalCard signal={undefined} rationale={undefined} />);

    expect(container).toBeEmptyDOMElement();
  });
});
