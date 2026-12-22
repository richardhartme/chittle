"use client";

import { useId } from "react";

import { useWidth } from "@/components/use-width";
import type { PaceBand } from "@/lib/assessment/measure";
import { whole } from "@/lib/format";

import { bandScale } from "./pace-chart-geometry";

/** Each band's colour on the scales (grey at the ends, amber either side of the ideal, green) and its word on the chip. */
const BANDS: Record<PaceBand, { tone: "outer" | "near" | "ideal"; chip: string }> = {
  "Very slow": { tone: "outer", chip: "Slow" },
  Slow: { tone: "near", chip: "Slow" },
  Ideal: { tone: "ideal", chip: "On pace" },
  Fast: { tone: "near", chip: "Fast" },
  "Very fast": { tone: "outer", chip: "Fast" },
};

const SCALE = { bar: 12, pointer: 7, bracket: 26, gap: 2 } as const;

/** The Rhythm drawer's chip: Active WPM's band, said plainly. */
export function PaceChip({ band }: { band: PaceBand }) {
  return <span className={`chip ${BANDS[band].tone}`}>{BANDS[band].chip}</span>;
}

/**
 * Five bands (very slow and very fast grey, slow and fast amber, the ideal green), a pointer at the
 * value, the band edges and end labels underneath, and an optional bracket above for a range.
 */
export function BandedScale({
  name,
  wpm,
  band,
  edges,
  range,
  explanation,
}: {
  name: string;
  wpm: number;
  band: PaceBand;
  edges: readonly number[];
  range?: [number, number];
  explanation: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId();
  const scale = bandScale(edges);
  const x = (fraction: number) => fraction * width;
  const barTop = (range ? SCALE.bracket : 0) + SCALE.pointer + 3;
  const barBottom = barTop + SCALE.bar;
  const pointer = x(scale.position(wpm));
  const bandIndex = scale.bands.findIndex((b) => b.label === band);
  const bandRange = [
    `under ${edges[0]}`,
    `${edges[0]}–${edges[1]}`,
    `${edges[1]}–${edges[2]}`,
    `${edges[2]}–${edges[3]}`,
    `over ${edges[3]}`,
  ][bandIndex];
  const title = `${name}: ${whole(wpm)}, ${band}`;
  const summary = [
    `${band} is ${bandRange} WPM, and the ideal is ${edges[1]}–${edges[2]} WPM.`,
    range && `The middle half of your fluent stretches was between ${whole(range[0])} and ${whole(range[1])} WPM.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="banded-scale">
      <div className="banded-scale-header">
        <h4>{name}</h4>
        <p>
          <strong>{whole(wpm)}</strong> <span className="muted">WPM · {band}</span>
        </p>
      </div>
      <div ref={ref}>
        <svg
          className="chart"
          role="img"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-summary`}
          width={width}
          height={barBottom + 34}
          viewBox={`0 0 ${width} ${barBottom + 34}`}
        >
          <title id={`${id}-title`}>{title}</title>
          {range && (
            <g className="scale-bracket">
              <path
                d={`M${x(scale.position(range[0]))},${SCALE.bracket - 4}v-5H${x(scale.position(range[1]))}v5`}
                fill="none"
              />
              <text
                x={(x(scale.position(range[0])) + x(scale.position(range[1]))) / 2}
                y={SCALE.bracket - 14}
                textAnchor="middle"
              >
                {whole(range[0])}–{whole(range[1])}
              </text>
            </g>
          )}
          {scale.bands.map((b, i) => (
            <rect
              key={b.label}
              className={`scale-band ${BANDS[b.label].tone}`}
              x={x(b.from) + (i > 0 ? SCALE.gap / 2 : 0)}
              y={barTop}
              width={Math.max(0, x(b.to) - x(b.from) - (i > 0 && i < 4 ? SCALE.gap : SCALE.gap / 2))}
              height={SCALE.bar}
              rx={4}
            />
          ))}
          <g className="scale-pointer">
            <path d={`M${pointer - 6},${barTop - SCALE.pointer - 2}h12l-6,${SCALE.pointer}z`} />
            <rect x={pointer - 1.5} y={barTop - 2} width={3} height={SCALE.bar + 4} rx={1.5} />
          </g>
          <g className="axis" aria-hidden="true">
            {edges.map((edge) => (
              <text key={edge} x={x(scale.position(edge))} y={barBottom + 14} textAnchor="middle">
                {edge}
              </text>
            ))}
            <text x={0} y={barBottom + 30}>
              Very slow
            </text>
            <text x={width} y={barBottom + 30} textAnchor="end">
              Too fast
            </text>
          </g>
        </svg>
      </div>
      <p id={`${id}-summary`} className="sr-only" aria-hidden="true">
        {summary}
      </p>
      <p className="muted chart-explanation">{explanation}</p>
    </div>
  );
}
