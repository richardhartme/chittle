"use client";

import {
  ACTIVE_WPM_BANDS,
  FLUENT_SEGMENT_MIN_WORDS,
  IDEAL_ACTIVE_WPM,
  LONG_GAP_SECONDS,
  OVERALL_WPM_BANDS,
  type Measurement,
} from "@/lib/assessment/measure";

import { BandedScale, PaceChip } from "./banded-scale";
import { PaceVariation } from "./pace-variation";
import { WpmOverTime } from "./wpm-over-time";

export { PaceChip };

/** The banded WPM scales, WPM over time and pace variation (SPEC → Assessment → Statistics). */
export function PaceCharts({ pace }: { pace: Measurement["pace"] }) {
  const [overallIdeal, overallFast] = [OVERALL_WPM_BANDS[1], OVERALL_WPM_BANDS[2]];
  return (
    <>
      <section className="stack" aria-labelledby="wpm-scales-title">
        <h3 id="wpm-scales-title">Words per minute</h3>
        <BandedScale
          name="Active WPM"
          wpm={pace.activeWpm}
          band={pace.activeBand}
          edges={ACTIVE_WPM_BANDS}
          explanation={`Your speed while speaking. It leaves out pauses of ${LONG_GAP_SECONDS} seconds or more. Between ${IDEAL_ACTIVE_WPM.min} and ${IDEAL_ACTIVE_WPM.max} words a minute is easy to follow.`}
        />
        {pace.baselineWpm !== null && pace.baselineBand !== null ? (
          <BandedScale
            name="Baseline WPM"
            wpm={pace.baselineWpm}
            band={pace.baselineBand}
            edges={ACTIVE_WPM_BANDS}
            range={pace.baselineRange ?? undefined}
            explanation={`Your natural pace. It is the median speed of your fluent stretches of speech, which are runs of ${FLUENT_SEGMENT_MIN_WORDS} or more words without a filler. The bracket shows the middle half of those stretches. Rush and drag zones are measured against your baseline.`}
          />
        ) : (
          <p className="muted">There wasn&apos;t enough fluent speech to find your baseline pace.</p>
        )}
        <BandedScale
          name="Overall WPM"
          wpm={pace.overallWpm}
          band={pace.overallBand}
          edges={OVERALL_WPM_BANDS}
          explanation={`Every word across the whole recording, pauses included, so it is lower than Active WPM. Between ${overallIdeal} and ${overallFast} words a minute is ideal.`}
        />
      </section>
      <WpmOverTime pace={pace} />
      <PaceVariation pace={pace} />
    </>
  );
}
