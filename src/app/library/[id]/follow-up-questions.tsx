"use client";

import { useFormStatus } from "react-dom";

import { practiseFollowUp } from "@/app/library/actions";

type Props = {
  recordingId: string;
  questions?: string[];
};

function PractiseFollowUpButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      {pending ? "Opening…" : "Practise this follow-up"}
    </button>
  );
}

/**
 * Displays transcript-grounded follow-up questions an interviewer is likely to ask next, each with
 * a one-click action to save it as a private custom question and launch practice with context.
 * Hidden when the assessment has no follow-up questions.
 */
export function FollowUpQuestionsCard({ recordingId, questions }: Props) {
  if (!questions || questions.length === 0) return null;

  return (
    <section className="card stack follow-up-questions" aria-labelledby="follow-up-questions-heading">
      <div>
        <h2 id="follow-up-questions-heading">Likely follow-up questions</h2>
        <p className="muted">Probing questions an interviewer may ask next based on what you said.</p>
      </div>
      <ul className="follow-up-list">
        {questions.map((question) => (
          <li key={question} className="follow-up-item">
            <p className="follow-up-question">{question}</p>
            <form action={practiseFollowUp}>
              <input type="hidden" name="recordingId" value={recordingId} />
              <input type="hidden" name="question" value={question} />
              <PractiseFollowUpButton />
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
