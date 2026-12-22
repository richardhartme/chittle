import { BAR_SIGNALS } from "@/lib/assessment/bar-signal";
import { DIMENSION_KEYS, DIMENSIONS, MAX_TOTAL } from "@/lib/assessment/dimensions";

import { FIRST_ATTEMPT, SAMPLE_QUESTION, total } from "./sample-answer";

/** A first attempt as Chittle hears it: the transcript marked up beside its seven scores. */
export function MarkedUpAnswer() {
  return (
    <section className="landing-sample" aria-labelledby="sample-heading" id="how-it-works">
      <div className="landing-intro">
        <h2 id="sample-heading">Hear your answer the way an interviewer does.</h2>
        <p>Chittle transcribes what you said, counts your fillers and hedges, and scores seven dimensions.</p>
      </div>
      <div className="sample-window panel">
        <div className="sample-bar">
          <span className="sample-dots" aria-hidden="true" />
          <p>{SAMPLE_QUESTION}</p>
        </div>
        <div className="sample-body">
          <div className="sample-transcript">
            <blockquote>
              <mark className="filler">Um</mark>, so, <mark className="hedge">I guess</mark> this was,{" "}
              <mark className="filler">like</mark>, last year at work. The payments people changed their API,{" "}
              <mark className="filler">uh</mark>, quite late, and we <mark className="padding">basically</mark> had to
              redo a big part of it. I was <mark className="hedge">sort of</mark> leading the team at the time, so I,{" "}
              <mark className="filler">um</mark>, tried to keep everyone calm.
            </blockquote>
            <ul className="sample-key" aria-label="What the marks mean">
              <li>
                <mark className="filler">Filler</mark>
              </li>
              <li>
                <mark className="hedge">Hedge</mark>
              </li>
              <li>
                <mark className="padding">Padding</mark>
              </li>
            </ul>
          </div>
          <div className="sample-scores">
            <p className="sample-total">
              <strong>{total(FIRST_ATTEMPT)}</strong>/{MAX_TOTAL}
              <span className="bar-chip">{BAR_SIGNALS.below_bar.label}</span>
            </p>
            <ul>
              {DIMENSION_KEYS.map((key) => (
                <li key={key} className={`dimension-key ${key}`}>
                  <span>{DIMENSIONS[key].name}</span>
                  <span className="sample-score">
                    {FIRST_ATTEMPT[key]}/{DIMENSIONS[key].max}
                  </span>
                  <span className="sample-track" aria-hidden="true">
                    <span style={{ width: `${(FIRST_ATTEMPT[key] / DIMENSIONS[key].max) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <p className="landing-small">A shortened sample answer, marked up here to show what Chittle listens for.</p>
    </section>
  );
}
