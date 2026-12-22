import type { CSSProperties, ReactNode } from "react";

import { Bubble, Scene, Scribble, Waveform } from "@/components/illustrations";
import { DIMENSION_KEYS, MAX_TOTAL } from "@/lib/assessment/dimensions";

import { FIRST_ATTEMPT, RETAKE, total } from "./sample-answer";

export function LandingSteps() {
  return (
    <div className="landing-steps">
      <Step
        number={1}
        title="Prepare."
        lead="Work out what they'll ask, and which of your stories answers it."
        points={[
          <>
            <strong>Target Roles</strong> turn a job description into a Role Brief: the seniority bar and the
            competencies that matter most.
          </>,
          <>
            <strong>Your Story Bank</strong> keeps your best experiences as short STAR notes, ready to reuse.
          </>,
          <>See at a glance which competencies have no story yet.</>,
        ]}
        scene={<PrepareScene />}
      />
      <Step
        number={2}
        title="Record."
        lead="Answer out loud, on camera or with audio only."
        points={[
          <>Prepare for as long as you like, then press record.</>,
          <>Keep collapsible Story cue cards beside you, or hide them when you&apos;re ready.</>,
          <>The timer shows when your time is up, but it never stops the recording.</>,
        ]}
        scene={<RecordScene />}
      />
      <Step
        number={3}
        title="Tighten."
        lead="Coach insights rework your own answer. They keep your facts and add none."
        points={[
          <>A better order for the points you made.</>,
          <>A stronger opening sentence, and shorter versions of your longest ones.</>,
          <>An ideal version, rewritten in the category&apos;s interview framework.</>,
        ]}
        scene={<TightenScene />}
      />
      <Step
        number={4}
        title="Retake."
        lead="Answer it again and see what changed, score by score."
        points={[
          <>Practise the likely follow-up questions your answer invites.</>,
          <>Vote on the areas to improve you want to work on, and later assessments check them.</>,
          <>Your dashboard charts every score and names what is improving.</>,
        ]}
        scene={<RetakeScene />}
      />
    </div>
  );
}

type StepProps = { number: number; title: string; lead: string; points: ReactNode[]; scene: ReactNode };

function Step({ number, title, lead, points, scene }: StepProps) {
  return (
    <section className="landing-step" aria-labelledby={`step-${number}`}>
      <div className="step-text">
        <h2 id={`step-${number}`}>
          <span className="step-box" aria-hidden="true">
            {number}
          </span>
          {title}
        </h2>
        <p className="step-lead">{lead}</p>
        <ul>
          {points.map((point, index) => (
            <li key={index}>
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </div>
      {scene}
    </section>
  );
}

function PrepareScene() {
  return (
    <Scene
      className="prepare"
      label="A Role Brief for a senior engineering manager. Two of its competencies have stories and one has none yet. A cue card holds one story's STAR notes."
    >
      <Scribble kind="loops" className="prepare-scribble" />
      <div className="paper brief">
        <b>Engineering Manager</b>
        <small>Senior</small>
        <ul>
          <li>
            Leadership <i className="covered">2 stories</i>
          </li>
          <li>
            Ownership <i className="covered">1 story</i>
          </li>
          <li>
            Conflict <i>No story yet</i>
          </li>
        </ul>
      </div>
      <div className="paper cue">
        <b>The checkout launch</b>
        <dl>
          <dt>S</dt>
          <dd>Payments API retired</dd>
          <dt>T</dt>
          <dd>Launch on time</dd>
          <dt>A</dt>
          <dd>Split work, cut two features</dd>
          <dt>R</dt>
          <dd>Conversion up 11%</dd>
        </dl>
      </div>
    </Scene>
  );
}

function RecordScene() {
  return (
    <Scene className="record" label="An answer being recorded, with a waveform, a timer and a stop button.">
      <Scribble kind="spring" className="record-scribble" />
      <Bubble shape="round" mouth="talking" fill="var(--pop-lilac)" />
      <div className="paper recorder">
        <Waveform played={0.62} />
        <div className="recorder-controls">
          <span className="recorder-stop" />
          <b>1:16</b>
          <small>of 2:00</small>
        </div>
      </div>
    </Scene>
  );
}

function TightenScene() {
  return (
    <Scene
      className="tighten"
      label="The points of an answer in the order they were said, then in a better order, with the result moved from last to first."
    >
      <div className="paper order">
        <b>Your order</b>
        <ol>
          <li>Led five developers</li>
          <li>Payments API retired</li>
          <li>Cut two features</li>
          <li className="result">Launched on time</li>
        </ol>
      </div>
      <svg className="order-arrow" viewBox="0 0 90 150" aria-hidden="true">
        <path
          d="M4 138C64 142 18 22 80 18M66 6l16 12-14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="paper order better">
        <b>Better order</b>
        <ol>
          <li className="result">Launched on time</li>
          <li>Led five developers</li>
          <li>Payments API retired</li>
          <li>Cut two features</li>
        </ol>
      </div>
    </Scene>
  );
}

function RetakeScene() {
  const attempts = [
    { name: "First attempt", scores: FIRST_ATTEMPT },
    { name: "Retake", scores: RETAKE },
  ];
  return (
    <Scene
      className="retake"
      label={`The first attempt scored ${total(FIRST_ATTEMPT)} and the retake ${total(RETAKE)}. A likely follow-up question is: how did you decide which two features to cut?`}
    >
      <Scribble kind="wave" className="retake-scribble" />
      <div className="paper attempts">
        {attempts.map(({ name, scores }) => (
          <div key={name} className="attempt">
            <b>{total(scores)}</b>
            <div className="attempt-bar" style={{ "--share": total(scores) / MAX_TOTAL } as CSSProperties}>
              {DIMENSION_KEYS.map((key) => (
                <span key={key} className={`dimension-key ${key}`} style={{ flexGrow: scores[key] }} />
              ))}
            </div>
            <small>{name}</small>
          </div>
        ))}
      </div>
      <div className="paper follow-up">
        <small>Likely follow-up</small>
        How did you decide which two features to cut?
      </div>
    </Scene>
  );
}
