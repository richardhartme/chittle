"use client";

import { type Mode, SPEAK_TIMES, type SpeakSeconds } from "@/lib/practice";

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "video", label: "Video and audio" },
  { value: "audio", label: "Audio only" },
];

const speakTimeLabel = (seconds: SpeakSeconds) => (seconds === null ? "Unlimited" : `${seconds / 60} min`);

type Props = {
  speakSeconds: SpeakSeconds;
  onSpeakSecondsChange: (seconds: SpeakSeconds) => void;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  interviewer: boolean;
  onInterviewerChange: (interviewer: boolean) => void;
};

/** Speaking time, recording mode, and Virtual Interviewer controls on Practice setup. */
export function RecordingOptions({
  speakSeconds,
  onSpeakSecondsChange,
  mode,
  onModeChange,
  interviewer,
  onInterviewerChange,
}: Props) {
  return (
    <div className="row setup-options">
      <fieldset className="choices speak-times">
        <legend>Speaking time</legend>
        {SPEAK_TIMES.map((seconds) => (
          <button
            key={String(seconds)}
            type="button"
            aria-pressed={speakSeconds === seconds}
            onClick={() => onSpeakSecondsChange(seconds)}
          >
            {speakTimeLabel(seconds)}
          </button>
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>Record</legend>
        {MODE_OPTIONS.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name="mode"
              value={option.value}
              checked={mode === option.value}
              onChange={() => onModeChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>Presence</legend>
        <label className="choice">
          <input
            type="checkbox"
            checked={interviewer}
            onChange={(event) => onInterviewerChange(event.target.checked)}
          />
          Virtual Interviewer
        </label>
      </fieldset>
    </div>
  );
}
