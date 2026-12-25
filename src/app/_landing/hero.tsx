import Link from "next/link";

import { Bubble } from "@/components/illustrations";
import { MAX_TOTAL } from "@/lib/assessment/dimensions";
import { INTERVIEW_CATEGORIES } from "@/lib/categories";

export function SignInButton() {
  return (
    <Link href="/login" className="button primary">
      Get started with email
    </Link>
  );
}

/** The headline, with an interview panel of speech bubbles looking in from either side. */
export function Hero() {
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
        <strong>Free to use, with no subscription.</strong> Assessment runs on your own Deepgram key plus your Anthropic
        or OpenAI key, and you pay them directly. <a href="#questions">What that means</a>
      </p>
      <div className="hero-categories">
        <p id="categories-label">Four kinds of interview question</p>
        <ul aria-labelledby="categories-label">
          {INTERVIEW_CATEGORIES.map((category) => (
            <li key={category.slug}>{category.name}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
