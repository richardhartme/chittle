"use client";

import Image from "next/image";
import { type ComponentProps, useEffect, useState, useSyncExternalStore } from "react";

import { Bubble } from "@/components/illustrations";

import type { MicLevelListener } from "./use-mic-level";

export type InterviewerPersona = Pick<ComponentProps<typeof Bubble>, "shape" | "mouth" | "fill" | "glasses" | "flip">;

export type InterviewerBackground = {
  id: string;
  src: string;
};

/** Static cast of speech-bubble interviewers, rotated randomly per recording session. */
export const INTERVIEWERS: readonly InterviewerPersona[] = [
  { shape: "round", mouth: "smile", fill: "var(--pop-sun)", glasses: true },
  { shape: "square", mouth: "smile", fill: "var(--pop-lilac)", flip: true },
  { shape: "wide", mouth: "wry", fill: "var(--pop-mint)", glasses: true },
  { shape: "round", mouth: "smile", fill: "var(--pop-coral)", flip: true },
] as const;

/** Static pool of editorial real-world room backdrops behind the Virtual Interviewer. */
export const INTERVIEWER_BACKGROUNDS: readonly InterviewerBackground[] = [
  { id: "home-study", src: "/interviewer-backgrounds/home-study.webp" },
  { id: "conference-room", src: "/interviewer-backgrounds/conference-room.webp" },
  { id: "city-office", src: "/interviewer-backgrounds/city-office.webp" },
  { id: "living-room", src: "/interviewer-backgrounds/living-room.webp" },
  { id: "cafe-nook", src: "/interviewer-backgrounds/cafe-nook.webp" },
] as const;

export function pickRandomInterviewerIndex(): number {
  return Math.floor(Math.random() * INTERVIEWERS.length);
}

/** Picks a random background index, excluding `excludeIndex` when provided so consecutive rooms differ. */
export function pickRandomBackgroundIndex(excludeIndex?: number): number {
  const count = INTERVIEWER_BACKGROUNDS.length;
  if (count <= 1 || excludeIndex === undefined || excludeIndex < 0 || excludeIndex >= count) {
    return Math.floor(Math.random() * count);
  }
  const offset = Math.floor(Math.random() * (count - 1));
  return offset >= excludeIndex ? offset + 1 : offset;
}

/** Call-tile label for the Virtual Interviewer stage. */
export function interviewerLabel(company?: string | null): string {
  const trimmed = company?.trim();
  return trimmed ? `Interviewer · ${trimmed}` : "Interviewer";
}

const BLINK_TICK_MS = 100;
const BLINK_MIN_MS = 3200;
const BLINK_MAX_MS = 5200;
const BLINK_DURATION_MS = 160;

const SPEECH_THRESHOLD = 18;
const PAUSE_THRESHOLD = 10;
const MIN_SPEECH_MS = 600;
const PAUSE_TRIGGER_MS = 350;
const NOD_DURATION_MS = 900;
const NOD_COOLDOWN_MS = 6000;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
}

function nextBlinkDelay(): number {
  return BLINK_MIN_MS + Math.floor(Math.random() * (BLINK_MAX_MS - BLINK_MIN_MS));
}

type Props = {
  persona: InterviewerPersona;
  background: InterviewerBackground;
  company?: string | null;
  subscribeMicLevel: (listener: MicLevelListener) => () => void;
  isRecording: boolean;
};

/** The room backdrop, interviewer character, and corner call-tile label inside the 16:9 stage. */
export function VirtualInterviewerBackdrop({ persona, background, company, subscribeMicLevel, isRecording }: Props) {
  const reducedMotion = usePrefersReducedMotion();
  const [blinking, setBlinking] = useState(false);
  const [nodding, setNodding] = useState(false);

  useEffect(() => {
    if (reducedMotion) return;

    let blinkUntil = 0;
    let nextBlinkAt = Date.now() + nextBlinkDelay();

    const timer = setInterval(() => {
      const now = Date.now();
      if (blinkUntil > 0 && now >= blinkUntil) {
        blinkUntil = 0;
        setBlinking(false);
      } else if (blinkUntil === 0 && now >= nextBlinkAt) {
        blinkUntil = now + BLINK_DURATION_MS;
        nextBlinkAt = blinkUntil + nextBlinkDelay();
        setBlinking(true);
      }
    }, BLINK_TICK_MS);

    return () => {
      clearInterval(timer);
      setBlinking(false);
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (!isRecording || reducedMotion) return;

    let speechMs = 0;
    let pauseMs = 0;
    let nodUntil = 0;
    let cooldownUntil = 0;
    let lastTick = Date.now();

    const unsubscribe = subscribeMicLevel((level) => {
      const now = Date.now();
      const dt = Math.max(0, now - lastTick);
      lastTick = now;

      if (nodUntil > 0 && now >= nodUntil) {
        nodUntil = 0;
        setNodding(false);
      }

      if (level >= SPEECH_THRESHOLD) {
        speechMs += dt;
        pauseMs = 0;
      } else if (level <= PAUSE_THRESHOLD) {
        if (speechMs >= MIN_SPEECH_MS) {
          pauseMs += dt;
          if (pauseMs >= PAUSE_TRIGGER_MS) {
            if (now >= cooldownUntil && nodUntil === 0) {
              nodUntil = now + NOD_DURATION_MS;
              cooldownUntil = now + NOD_COOLDOWN_MS;
              setNodding(true);
            }
            speechMs = 0;
            pauseMs = 0;
          }
        } else {
          speechMs = 0;
          pauseMs = 0;
        }
      }
    });

    return () => {
      unsubscribe();
      setNodding(false);
    };
  }, [isRecording, reducedMotion, subscribeMicLevel]);

  const isBlinking = !reducedMotion && blinking;
  const isNodding = isRecording && !reducedMotion && nodding;

  return (
    <>
      <Image
        className="interviewer-background"
        src={background.src}
        alt=""
        aria-hidden="true"
        fill
        unoptimized
        sizes="(max-width: 1000px) 100vw, 952px"
        data-background={background.id}
      />
      <div
        className="interviewer-figure"
        data-blinking={isBlinking ? "true" : undefined}
        data-nodding={isNodding ? "true" : undefined}
      >
        <Bubble
          shape={persona.shape}
          mouth={persona.mouth}
          fill={persona.fill}
          look="center"
          glasses={persona.glasses}
          flip={persona.flip}
          blinking={isBlinking}
        />
      </div>
      <span className="interviewer-label">{interviewerLabel(company)}</span>
    </>
  );
}
