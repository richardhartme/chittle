"use client";

import { practiseFollowUp } from "@/app/library/actions";
import { SubmitButton } from "@/components/submit-button";

type Props = {
  recordingId: string;
  questions?: string[];
};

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
        {questions.map((question, index) => (
          <li key={`${question}-${index}`} className="follow-up-item">
            <p className="follow-up-question">{question}</p>
            <form action={practiseFollowUp}>
              <input type="hidden" name="recordingId" value={recordingId} />
              <input type="hidden" name="question" value={question} />
              <SubmitButton label="Practise this follow-up" pendingLabel="Opening…" />
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
