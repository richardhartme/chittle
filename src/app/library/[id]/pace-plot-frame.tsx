"use client";

import { linearScale, timeTicks, wpmAxis } from "./pace-chart-geometry";

export const PLOT = { height: 210, top: 22, right: 52, bottom: 26, left: 38 } as const;

export const formatCount = (n: number, noun: string, plural = `${noun}s`) =>
  n === 0 ? `no ${plural}` : `${n} ${n === 1 ? noun : plural}`;

/** The plot area's scales and gridlines at a width, shared by WPM over time and pace variation. */
export function plotFrame(width: number, endSeconds: number, wpmValues: number[]) {
  const right = width - PLOT.right;
  const bottom = PLOT.height - PLOT.bottom;
  const axis = wpmAxis(wpmValues);
  const x = linearScale([0, endSeconds], [PLOT.left, right]);
  const y = linearScale(axis.domain, [bottom, PLOT.top]);
  const xTicks = timeTicks(endSeconds, Math.max(2, Math.floor((right - PLOT.left) / 56)));
  const grid = (
    <g className="axis" aria-hidden="true">
      {axis.ticks.map((t) => (
        <g key={t}>
          <line className="gridline" x1={PLOT.left} x2={right} y1={y(t)} y2={y(t)} />
          <text x={PLOT.left - 6} y={y(t) + 4} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      <text x={PLOT.left - 6} y={PLOT.top - 10} textAnchor="end">
        WPM
      </text>
      {xTicks.map((t) => (
        <text key={t} x={x(t)} y={bottom + 18} textAnchor="middle">
          {t}s
        </text>
      ))}
    </g>
  );
  /** Whether a WPM is on the axis: thresholds past `WPM_AXIS_LIMITS` aren't drawn rather than pinned to the edge. */
  const onAxis = (wpm: number | null): wpm is number => wpm !== null && wpm >= axis.domain[0] && wpm <= axis.domain[1];
  return { right, bottom, x, y, grid, onAxis };
}

/** A dashed reference line across the plot, labelled at its right-hand end. */
export function ThresholdLine({
  className,
  y,
  left,
  right,
  label,
}: {
  className: string;
  y: number;
  left: number;
  right: number;
  label: string;
}) {
  return (
    <g className={`threshold ${className}`}>
      <line x1={left} x2={right} y1={y} y2={y} />
      <text x={right + 6} y={y + 4} aria-hidden="true">
        {label}
      </text>
    </g>
  );
}
