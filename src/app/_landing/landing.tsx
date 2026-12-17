import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { DimensionIcon } from "@/components/dimension-icons";
import { Bubble, Scene, Scribble, Waveform } from "@/components/illustrations";
import { DIMENSION_GROUPS, DIMENSION_KEYS, DIMENSIONS, MAX_TOTAL } from "@/lib/assessment/dimensions";

import { FIRST_ATTEMPT, RETAKE, SAMPLE_QUESTION, total } from "./sample-answer";
import "./landing.css";

const CATEGORIES = ["Behavioural", "Intro & Pitch", "Opinion / Case", "Project / Technical Walkthrough"];

const QUESTIONS: { question: string; answer: ReactNode }[] = [
  {
    question: "Is Chittle free?",
    answer:
      "Yes. There's no subscription or paid plan, and Chittle never asks for a card. Assessment and Role Brief extraction run on your own Deepgram and Anthropic API keys, so those providers bill you directly for what you use.",
  },
  {
    question: "Do I have to be on camera?",
    answer: "No. Record video and audio, or audio only. Both are scored the same way.",
  },
  {
    question: "What do I need to get started?",
    answer:
      "An email address to sign in. You can record answers and build your Story Bank straight away. To have answers assessed, add your Deepgram and Anthropic API keys on your account page. Chittle stores them encrypted.",
  },
  {
    question: "What is my answer judged against?",
    answer:
      "The framework for its category: STAR for Behavioural, Present / Past / Future for Intro & Pitch, PREP for Opinion / Case, and Context / Trade-offs / Execution / Outcome for Project / Technical Walkthrough.",
  },
  {
    question: "Will my accent lower my score?",
    answer: "Never. Clarity measures how clearly the transcription heard your words, not how you sound.",
  },
  {
    question: "Who can see my recordings?",
    answer:
      "No other Chittle user can. The same goes for your Target Roles and Story Bank. Deleting a recording deletes its file, transcript and results. Deleting your account deletes all your recordings, Target Roles, Stories and saved keys.",
  },
  {
    question: "Where do my recordings go?",
    answer:
      "Chittle stores them. To assess one, it sends the recording to Deepgram to transcribe, then the transcript to Anthropic to score, along with your background and any Target Role or Story you attached. Both run under your own accounts with them.",
  },
  {
    question: "Can I practise my own questions?",
    answer: "Yes. Write your own, ask for another, or let Chittle tailor questions to a Target Role.",
  },
];

/** The signed-out home page: what Chittle does, followed through one sample answer from first attempt to retake. */
export function Landing() {
  return (
    <div className="landing">
      <Hero />
      <MarkedUpAnswer />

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

      <section className="landing-rewrite" aria-labelledby="rewrite-heading">
        <div className="rewrite-art" aria-hidden="true">
          <Bubble shape="square" mouth="talking" fill="var(--pop-sun)" />
          <Scribble kind="wave" className="rewrite-scribble" />
        </div>
        <div className="rewrite-text">
          <h2 id="rewrite-heading">Same point, half the words.</h2>
          <p className="rewrite-before">
            <del>
              The first thing I did was get everyone in a room and, you know, lay out exactly what had changed and what
              hadn&apos;t.
            </del>
          </p>
          <p className="rewrite-after">
            <ins>First, I got everyone together and laid out exactly what had changed.</ins>
          </p>
          <p className="landing-small">From the coach insights on a sample answer. Saved 11 words.</p>
        </div>
      </section>

      <Scoring />

      <section className="landing-questions" aria-labelledby="questions-heading" id="questions">
        <h2 id="questions-heading">Common questions</h2>
        <div className="questions-grid">
          {QUESTIONS.map(({ question, answer }) => (
            <div key={question}>
              <h3>{question}</h3>
              <p>{answer}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-cta panel" aria-labelledby="cta-heading">
        <Scribble kind="loops" className="cta-scribble-end" />
        <Scribble kind="wave" className="cta-scribble-start" />
        <h2 id="cta-heading">Ready for your next interview?</h2>
        <p>Say the first version here, not in the room.</p>
        <SignInButton />
      </section>
    </div>
  );
}

/** The headline, with an interview panel of speech bubbles looking in from either side. */
function Hero() {
  return (
    <section className="landing-hero">
      <div className="hero-panel" aria-hidden="true">
        <Bubble shape="round" mouth="flat" fill="var(--pop-mint)" glasses />
        <Bubble shape="square" mouth="smile" fill="var(--pop-coral)" />
        <Bubble shape="wide" mouth="open" fill="var(--pop-sun)" raisedBrow />
        <Bubble shape="wide" mouth="smile" fill="var(--pop-lilac)" look="left" flip glasses />
        <Bubble shape="round" mouth="wry" fill="var(--pop-sun)" look="left" flip raisedBrow />
        <Bubble shape="square" mouth="talking" fill="var(--pop-mint)" look="left" flip />
      </div>
      <h1>Practise interviews and rehearse your stories.</h1>
      <p className="hero-lead">
        Record your answers to interview questions and get role-calibrated feedback out of {MAX_TOTAL}, down to the
        words worth cutting.
      </p>
      <div className="hero-actions">
        <SignInButton />
        <a href="#how-it-works" className="button">
          See how it works
        </a>
      </div>
      <p className="hero-free">
        <strong>Free to use, with no subscription.</strong> Assessment runs on your own Deepgram and Anthropic keys, and
        you pay them directly. <a href="#questions">What that means</a>
      </p>
      <div className="hero-categories">
        <p id="categories-label">Four kinds of interview question</p>
        <ul aria-labelledby="categories-label">
          {CATEGORIES.map((category) => (
            <li key={category}>{category}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** A first attempt as Chittle hears it: the transcript marked up beside its seven scores. */
function MarkedUpAnswer() {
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
              <span className="bar-chip">Below bar</span>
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

/** Where the 1000 points come from: one bar to scale, then each dimension explained. */
function Scoring() {
  return (
    <section className="landing-scoring" aria-labelledby="scoring-heading" id="scoring">
      <div className="landing-intro">
        <h2 id="scoring-heading">{MAX_TOTAL} points, seven dimensions.</h2>
        <p>
          Claude judges what you said against the category&apos;s interview framework. How you said it is measured
          directly from your recording. Open any dimension to see its sub-scores and the feedback on each one.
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

function SignInButton() {
  return (
    <Link href="/login" className="button primary">
      Get started with email
    </Link>
  );
}
