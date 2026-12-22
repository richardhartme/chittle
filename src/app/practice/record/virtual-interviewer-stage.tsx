"use client";

import type { ComponentProps } from "react";

import { Bubble } from "@/components/illustrations";

export type InterviewerPersona = Pick<ComponentProps<typeof Bubble>, "shape" | "mouth" | "fill" | "glasses" | "flip">;

/** Static cast of speech-bubble interviewers, rotated randomly per recording session. */
export const INTERVIEWERS: readonly InterviewerPersona[] = [
  { shape: "round", mouth: "smile", fill: "var(--pop-sun)", glasses: true },
  { shape: "square", mouth: "smile", fill: "var(--pop-lilac)", flip: true },
  { shape: "wide", mouth: "wry", fill: "var(--pop-mint)", glasses: true },
  { shape: "round", mouth: "smile", fill: "var(--pop-coral)", flip: true },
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
      <div className="interviewer-figure">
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
