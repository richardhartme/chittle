"use client";

import { useId } from "react";

import { useWidth } from "@/components/use-width";
import { DRAG_FACTOR, RUSH_FACTOR, ZONE_MIN_WORDS, type Measurement, type Segment } from "@/lib/assessment/measure";
import { whole } from "@/lib/format";

import { formatCount, PLOT, plotFrame, ThresholdLine } from "./pace-plot-frame";

const percent = (factor: number) => Math.round(Math.abs(factor - 1) * 100);

/** Each stretch of speech at its WPM, against the baseline range and the rush and drag thresholds. */
export function PaceVariation({ pace }: { pace: Measurement["pace"] }) {
  const id = useId();
  const { segments, baselineWpm, baselineRange, rushThreshold, dragThreshold } = pace;
  const end = segments.at(-1)?.end ?? 0;
  const references = [baselineWpm, ...(baselineRange ?? []), rushThreshold, dragThreshold].filter((v) => v !== null);
  const [ref, width] = useWidth<HTMLDivElement>();
  if (segments.length === 0) return null;
  const plot = plotFrame(width, end, [...segments.map((s) => s.wpm), ...references]);
  const { x, y, right, onAxis } = plot;
  const rushStarts = new Set(pace.rushZones.map((z) => z.start));
  const dragStarts = new Set(pace.dragZones.map((z) => z.start));
  const zone = (s: Segment) => (rushStarts.has(s.start) ? "rush" : dragStarts.has(s.start) ? "drag" : "speech");
  const wpms = segments.map((s) => s.wpm);
  const summary = [
    `${formatCount(segments.length, "stretch", "stretches")} of speech`,
    `from ${whole(Math.min(...wpms))} to ${whole(Math.max(...wpms))} WPM`,
    baselineWpm !== null ? `against a baseline of ${whole(baselineWpm)} WPM.` : "with no baseline to compare against.",
    baselineWpm !== null
      ? `${formatCount(pace.rushZones.length, "rush zone")} and ${formatCount(pace.dragZones.length, "drag zone")}.`
      : "",
  ].join(" ");
  return (
    <section className="stack" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>Pace variation</h3>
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
          <title id={`${id}-title`}>Pace variation</title>
          {baselineRange && (
            <rect
              className="baseline-range"
              x={PLOT.left}
              width={right - PLOT.left}
              y={y(baselineRange[1])}
              height={y(baselineRange[0]) - y(baselineRange[1])}
            />
          )}
          {plot.grid}
          {baselineWpm !== null && (
            <g className="baseline">
              <line x1={PLOT.left} x2={right} y1={y(baselineWpm)} y2={y(baselineWpm)} />
              <text x={right + 6} y={y(baselineWpm) + 4} aria-hidden="true">
                Base
              </text>
            </g>
          )}
          {onAxis(rushThreshold) && (
            <ThresholdLine className="rush" y={y(rushThreshold)} left={PLOT.left} right={right} label="Rush" />
          )}
          {onAxis(dragThreshold) && (
            <ThresholdLine className="drag" y={y(dragThreshold)} left={PLOT.left} right={right} label="Drag" />
          )}
          {segments.map((s) => {
            const kind = zone(s);
            return (
              <g key={s.start} className={`segment ${kind}`}>
                <line x1={x(s.start)} x2={x(s.end)} y1={y(s.wpm)} y2={y(s.wpm)} />
                <rect
                  className="hit"
                  x={x(s.start) - 4}
                  width={x(s.end) - x(s.start) + 8}
                  y={y(s.wpm) - 12}
                  height={24}
                >
                  <title>{`${s.start.toFixed(1)}–${s.end.toFixed(1)}s: ${whole(s.wpm)} WPM, ${s.words} words${kind === "speech" ? "" : `, ${kind} zone`}`}</title>
                </rect>
              </g>
            );
          })}
        </svg>
      </div>
      <p id={`${id}-summary`} className="sr-only" aria-hidden="true">
        {summary}
      </p>
      <ul className="chart-legend" aria-label="Pace variation key">
        <li>
          <span className="key segment speech" aria-hidden="true" /> Stretch of speech
        </li>
        {baselineRange && (
          <li>
            <span className="key baseline-range" aria-hidden="true" /> Baseline range
          </li>
        )}
        {rushThreshold !== null && (
          <li>
            <span className="key segment rush" aria-hidden="true" /> Rush zone
          </li>
        )}
        {dragThreshold !== null && (
          <li>
            <span className="key segment drag" aria-hidden="true" /> Drag zone
          </li>
        )}
        {rushThreshold !== null && (
          <li>
            <span className="key threshold rush" aria-hidden="true" /> Rush threshold
          </li>
        )}
        {dragThreshold !== null && (
          <li>
            <span className="key threshold drag" aria-hidden="true" /> Drag threshold
          </li>
        )}
      </ul>
      {baselineWpm !== null && (
        <p className="muted chart-explanation">
          Stretches of {ZONE_MIN_WORDS} or more words that run more than {percent(RUSH_FACTOR)}% faster than your
          baseline are rush zones, and more than {percent(DRAG_FACTOR)}% slower are drag zones. Shorter stretches are
          too brief to judge.
        </p>
      )}
    </section>
  );
}
