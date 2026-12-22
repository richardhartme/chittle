"use client";

import { Bubble } from "@/components/illustrations";

export type InterviewerPersona = {
  id: string;
  shape: "round" | "square" | "wide";
  mouth: "smile" | "flat" | "wry";
  fill: string;
  glasses?: boolean;
  flip?: boolean;
};

/** Static cast of speech-bubble interviewers, rotated randomly per recording session. */
export const INTERVIEWERS: readonly InterviewerPersona[] = [
  { id: "sun-round", shape: "round", mouth: "smile", fill: "var(--pop-sun)", glasses: true },
  { id: "lilac-square", shape: "square", mouth: "smile", fill: "var(--pop-lilac)", flip: true },
  { id: "mint-wide", shape: "wide", mouth: "wry", fill: "var(--pop-mint)", glasses: true },
  { id: "coral-round", shape: "round", mouth: "smile", fill: "var(--pop-coral)", flip: true },
] as const;

export function pickRandomInterviewerIndex(): number {
  return Math.floor(Math.random() * INTERVIEWERS.length);
}

/** Call-tile label for the Virtual Interviewer stage. */
export function interviewerLabel(company?: string | null): string {
  const trimmed = company?.trim();
  return trimmed ? `Interviewer · ${trimmed}` : "Interviewer";
}

type Props = {
  persona: InterviewerPersona;
  company?: string | null;
};

/** The interviewer character and corner call-tile label inside the 16:9 stage. */
export function VirtualInterviewerBackdrop({ persona, company }: Props) {
  return (
    <>
      <div className="interviewer-figure" data-interviewer={persona.id}>
        <Bubble
          shape={persona.shape}
          mouth={persona.mouth}
          fill={persona.fill}
          look="center"
          glasses={persona.glasses}
          flip={persona.flip}
        />
      </div>
      <span className="interviewer-label">{interviewerLabel(company)}</span>
    </>
  );
}
