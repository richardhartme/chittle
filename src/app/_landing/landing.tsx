import Image, { type StaticImageData } from "next/image";
import Link from "next/link";

import { DimensionIcon } from "@/components/dimension-icons";
import { DIMENSION_GROUPS, DIMENSIONS } from "@/lib/assessment/dimensions";

import betterOrder from "./better-order.png";
import dimensions from "./dimensions.png";
import results from "./results.png";
import shorterWays from "./shorter-ways.png";

// The screenshots are of a demo account (npm run db:seed-demo), taken at 390 by 844 at 2x in the light theme.

const STEPS = [
  {
    title: "Pick an interview question",
    body: "Choose Behavioural, Intro & Pitch, Opinion / Case, or Project / Technical Walkthrough. Attach a Target Role or a Story from your Story Bank, ask for another question, or write your own.",
  },
  {
    title: "Record your answer",
    body: "Prepare for as long as you like — with collapsible Story cue cards when you need them — then press record. The timer shows when your time is up, but it never stops the recording.",
  },
  {
    title: "Get role-calibrated feedback",
    body: "Chittle transcribes and scores your answer out of 1000, highlights what to tighten next time, and suggests likely follow-up questions. Practise the question again to see your progress.",
  },
];

/** The signed-out home page: what Chittle does, how it works, and screens from a sample interview answer. */
export function Landing() {
  return (
    <div className="landing">
      <section className="hero">
        <h1>
          Practise interviews and rehearse <mark>your stories</mark>.
        </h1>
        <p className="muted">
          Prepare Target Roles and a personal STAR Story Bank, record answers to interview questions on camera or with
          audio only, and get role-calibrated feedback out of 1000.
        </p>
        <SignInButton />
      </section>

      <ol className="steps" aria-label="How it works">
        {STEPS.map(({ title, body }, index) => (
          <li key={title}>
            <span className="step-number" aria-hidden="true">
              {index + 1}
            </span>
            <h2>{title}</h2>
            <p>{body}</p>
          </li>
        ))}
      </ol>

      <section className="feature" aria-labelledby="feature-results">
        <div className="feature-text">
          <h2 id="feature-results">See where your score came from</h2>
          <p>
            Your score breaks down what you said and how you said it. Open any dimension to see its sub-scores, the
            feedback on each one, and statistics such as your words per minute over time and the filler words you used
            most.
          </p>
          <p>When you practise an interview question again, each score shows its change since your previous attempt.</p>
        </div>
        <div className="phone-shots">
          <PhoneShot
            src={results}
            alt="A results page with the interview question, a link to practise it again, an audio player, the coach insights summary and a score of 868 out of 1000."
            caption="Your score and the one change that would help most"
          />
          <PhoneShot
            src={dimensions}
            alt="Dimension scores, each up on the previous attempt, split into What you said and How you said it."
            caption="What you said and how you said it, compared with your previous attempt"
          />
        </div>
      </section>

      <section className="feature reverse" aria-labelledby="feature-coach">
        <div className="feature-text">
          <h2 id="feature-coach">Coach insights for every answer</h2>
          <p>
            Coach insights reorder your points, suggest a stronger opening sentence and give shorter versions of your
            longest sentences.
          </p>
          <p>
            The ideal version is your answer rewritten in the category&apos;s interview framework — STAR for
            Behavioural, Present / Past / Future for Intro &amp; Pitch, PREP for Opinion / Case, and Context /
            Trade-offs / Execution / Outcome for Project / Technical Walkthrough. It keeps your facts and adds none.
          </p>
        </div>
        <div className="phone-shots">
          <PhoneShot
            src={betterOrder}
            alt="Coach insights with the points of the answer in the order spoken, then a better order."
            caption="Your order, then a better order"
          />
          <PhoneShot
            src={shorterWays}
            alt="A suggested opening line, then two long sentences from the answer struck through, each with a shorter version and the words it saves."
            caption="A suggested first sentence, and shorter versions of long sentences"
          />
        </div>
      </section>
      <p className="muted landing-note">These screenshots show a sample interview answer.</p>

      <section className="landing-scored" aria-labelledby="scored-heading">
        <div className="section-intro">
          <h2 id="scored-heading">What&apos;s scored</h2>
          <p className="muted">
            Your score out of 1000 combines what you said — judged by Claude against the category&apos;s interview
            framework — with how you said it — measured directly from your recording.
          </p>
        </div>
        {DIMENSION_GROUPS.map(({ title, keys }) => (
          <section key={title} className="dimension-group" aria-label={title}>
            <h3 className="dimension-group-title">{title}</h3>
            <ul className="landing-dimensions">
              {keys.map((key) => (
                <li key={key} className={`dimension-key ${key}`}>
                  <DimensionIcon dimension={key} />
                  <h4>
                    {DIMENSIONS[key].name} <span className="muted">{DIMENSIONS[key].max}</span>
                  </h4>
                  <p>{DIMENSIONS[key].description}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <div className="landing-more">
        <section className="card stack" aria-labelledby="progress-heading">
          <h2 id="progress-heading">Your progress over time</h2>
          <p>
            Your dashboard charts your interview scores over time. Claude compares your recent practices and names what
            is improving. Vote on the areas to improve you want to work on, and later assessments check them.
          </p>
        </section>
        <section className="card stack" aria-labelledby="keys-heading">
          <h2 id="keys-heading">Your keys and recordings</h2>
          <p>
            Assessment and Role Brief extraction use your own Deepgram and Anthropic API keys. You add them on your
            account page, and Chittle stores them encrypted. Only you can see your Target Roles, Story Bank and
            recordings. Deleting a recording deletes its file, transcript and results.
          </p>
        </section>
      </div>

      <section className="hero landing-cta" aria-labelledby="cta-heading">
        <h2 id="cta-heading">Ready for your next interview?</h2>
        <SignInButton />
      </section>
    </div>
  );
}

function SignInButton() {
  return (
    <Link href="/login" className="button primary">
      Get started with email
    </Link>
  );
}

function PhoneShot({ src, alt, caption }: { src: StaticImageData; alt: string; caption: string }) {
  return (
    <figure className="phone-shot">
      <Image src={src} alt={alt} sizes="(max-width: 720px) 70vw, 250px" placeholder="blur" />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
