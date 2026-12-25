import type { ReactNode } from "react";

const QUESTIONS: { question: string; answer: ReactNode }[] = [
  {
    question: "Is Chittle free?",
    answer:
      "Yes. There's no subscription or paid plan, and Chittle never asks for a card. Assessment and Role Brief extraction run on your own Deepgram key plus your Anthropic or OpenAI API key, so those providers bill you directly for what you use.",
  },
  {
    question: "Do I have to be on camera?",
    answer: "No. Record video and audio, or audio only. Both are scored the same way.",
  },
  {
    question: "What do I need to get started?",
    answer:
      "An email address to sign in. You can record answers and build your Story Bank straight away. To have answers assessed, add your Deepgram key and an Anthropic or OpenAI API key on your account page. Chittle stores them encrypted.",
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
      "Chittle stores them. To assess one, it sends the recording to Deepgram to transcribe, then the transcript to your active AI provider (Anthropic or OpenAI) to score, along with your background and any Target Role or Story you attached. Both run under your own accounts with them.",
  },
  {
    question: "Can I practise my own questions?",
    answer: "Yes. Write your own, ask for another, or let Chittle tailor questions to a Target Role.",
  },
];

export function LandingFaq() {
  return (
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
  );
}
