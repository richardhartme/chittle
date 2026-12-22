"use client";

import { useEffect, useState } from "react";

/** A live input level for the microphone, so a muted or wrong input shows up before recording. */
export function LevelMeter({ stream }: { stream: MediaStream }) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (typeof AudioContext === "undefined") return;

    const context = new AudioContext();
    if (context.state === "suspended" && typeof context.resume === "function") {
      void context.resume().catch(() => {});
    }
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);

    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / samples.length);
      // Square root spreads out the quiet end, where speech mostly sits.
      setLevel(Math.min(100, Math.round(Math.sqrt(rms) * 100)));
    }, 100);

    return () => {
      clearInterval(timer);
      source.disconnect();
      void context.close().catch(() => {});
    };
  }, [stream]);

  return (
    <div className="stack">
      <p className="muted">Microphone ready. Say something to check the level.</p>
      <div
        className="level-meter"
        role="meter"
        aria-label="Microphone level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={level}
      >
        <div className="level-meter-fill" style={{ width: `${level}%` }} />
      </div>
    </div>
  );
}
