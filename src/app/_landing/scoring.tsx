import type { CSSProperties } from "react";

import { DimensionIcon } from "@/components/dimension-icons";
import { DIMENSION_GROUPS, DIMENSION_KEYS, DIMENSIONS, MAX_TOTAL } from "@/lib/assessment/dimensions";

/** Where the 1000 points come from: one bar to scale, then each dimension explained. */
export function Scoring() {
  return (
    <section className="landing-scoring" aria-labelledby="scoring-heading" id="scoring">
      <div className="landing-intro">
        <h2 id="scoring-heading">{MAX_TOTAL} points, seven dimensions.</h2>
        <p>
          Your chosen AI provider (Anthropic or OpenAI) judges what you said against the category&apos;s interview
          framework. How you said it is measured directly from your recording. Open any dimension to see its sub-scores
          and the feedback on each one.
        </p>
      </div>
      <div className="scoring-bar" aria-hidden="true">
        {DIMENSION_KEYS.map((key) => (
          <span
            key={key}
            className={`dimension-key ${key}`}
            style={{ "--share": DIMENSIONS[key].max } as CSSProperties}
          >
            {DIMENSIONS[key].max}
          </span>
        ))}
      </div>
      <div className="scoring-groups">
        {DIMENSION_GROUPS.map(({ title, keys }) => (
          <section key={title} aria-label={title}>
            <h3>
              {title} <span>{keys.reduce((sum, key) => sum + DIMENSIONS[key].max, 0)}</span>
            </h3>
            <ul>
              {keys.map((key) => (
                <li key={key} className={`dimension-key ${key}`}>
                  <DimensionIcon dimension={key} />
                  <div>
                    <h4>
                      {DIMENSIONS[key].name} <span>{DIMENSIONS[key].max}</span>
                    </h4>
                    <p>{DIMENSIONS[key].description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
