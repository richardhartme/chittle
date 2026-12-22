"use client";

import { useId } from "react";

import { useWidth } from "@/components/use-width";
import { IDEAL_ACTIVE_WPM, WINDOW_SECONDS, type Measurement } from "@/lib/assessment/measure";
import { whole } from "@/lib/format";

import { smoothPath, type Point } from "./pace-chart-geometry";
import { formatCount, PLOT, plotFrame, ThresholdLine } from "./pace-plot-frame";

/** Windowed WPM as a smoothed line against seconds, over the ideal band and the rush and drag thresholds. */
export function WpmOverTime({ pace }: { pace: Measurement["pace"] }) {
  const id = useId();
  const { windows, average, range } = pace.overTime;
  const end = windows.at(-1)?.end ?? 0;
  const thresholds = [pace.rushThreshold, pace.dragThreshold].filter((t) => t !== null);
  const [ref, width] = useWidth<HTMLDivElement>();
  if (windows.length === 0) return null;
  const plot = plotFrame(width, end, [
    ...windows.map((w) => w.wpm),
    IDEAL_ACTIVE_WPM.min,
    IDEAL_ACTIVE_WPM.max,
    ...thresholds,
  ]);
  const { x, y, right, onAxis } = plot;
  const points: Point[] = windows.map((w) => [x((w.start + w.end) / 2), y(w.wpm)]);
  const last = points[points.length - 1];
  return (
    <section className="stack" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>WPM over time</h3>
      <div ref={ref}>
        <svg
          className="chart"
          role="img"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-summary`}
          width={width}
          height={PLOT.height}
          viewBox={`0 0 ${width} ${PLOT.height}`}
        >
          <title id={`${id}-title`}>WPM over time</title>
          <rect
            className="ideal-band"
            x={PLOT.left}
            width={right - PLOT.left}
            y={y(IDEAL_ACTIVE_WPM.max)}
            height={y(IDEAL_ACTIVE_WPM.min) - y(IDEAL_ACTIVE_WPM.max)}
          />
          <text x={right + 6} y={(y(IDEAL_ACTIVE_WPM.min) + y(IDEAL_ACTIVE_WPM.max)) / 2 + 4} aria-hidden="true">
            Ideal
          </text>
          {plot.grid}
          {onAxis(pace.rushThreshold) && (
            <ThresholdLine className="rush" y={y(pace.rushThreshold)} left={PLOT.left} right={right} label="Rush" />
          )}
          {onAxis(pace.dragThreshold) && (
            <ThresholdLine className="drag" y={y(pace.dragThreshold)} left={PLOT.left} right={right} label="Drag" />
          )}
          <path className="wpm-line" d={smoothPath(points)} />
          <circle className="end-dot" cx={last[0]} cy={last[1]} r={4} />
          {windows.map((w) => (
            <rect
              key={w.start}
              className="hit"
              x={x(w.start)}
              width={x(w.end) - x(w.start)}
              y={PLOT.top}
              height={plot.bottom - PLOT.top}
            >
              <title>{`${whole(w.start)}–${whole(w.end)}s: ${whole(w.wpm)} WPM`}</title>
            </rect>
          ))}
        </svg>
      </div>
      <p id={`${id}-summary`} className="sr-only" aria-hidden="true">
        {`Your pace was between ${whole(range[0])} and ${whole(range[1])} WPM across ${formatCount(windows.length, "window")} of about ${WINDOW_SECONDS} seconds. The average was ${whole(average)} WPM. The ideal is ${IDEAL_ACTIVE_WPM.min}–${IDEAL_ACTIVE_WPM.max} WPM.`}
      </p>
      <p className="muted chart-explanation">
        Your words per minute every {WINDOW_SECONDS} seconds or so. The green band is the ideal {IDEAL_ACTIVE_WPM.min}–
        {IDEAL_ACTIVE_WPM.max} WPM.
      </p>
    </section>
  );
}
