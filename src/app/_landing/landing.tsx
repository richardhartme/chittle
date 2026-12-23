import { Bubble, Scribble } from "@/components/illustrations";

import { LandingFaq } from "./faq";
import { Hero, SignInButton } from "./hero";
import { LandingFrame } from "./landing-frame";
import { MarkedUpAnswer } from "./marked-up-answer";
import { Scoring } from "./scoring";
import { LandingSteps } from "./steps";
import "./landing.css";

/** The signed-out home page: what Chittle does, followed through one sample answer from first attempt to retake. */
export function Landing() {
  return (
    <LandingFrame>
      <Hero />
      <MarkedUpAnswer />
      <LandingSteps />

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
      <LandingFaq />

      <section className="landing-cta panel" aria-labelledby="cta-heading">
        <Scribble kind="loops" className="cta-scribble-end" />
        <Scribble kind="wave" className="cta-scribble-start" />
        <h2 id="cta-heading">Ready for your next interview?</h2>
        <p>Say the first version here, not in the room.</p>
        <SignInButton />
      </section>
    </LandingFrame>
  );
}
