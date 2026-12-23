"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type MicLevelListener = (level: number) => void;

export type MicLevelFeed = {
  level: number;
  subscribe: (listener: MicLevelListener) => () => void;
};

/** Samples live microphone energy (0–100) from a MediaStream using a single AudioContext. */
export function useMicLevel(stream: MediaStream | null): MicLevelFeed {
  const [level, setLevel] = useState(0);
  const listenersRef = useRef(new Set<MicLevelListener>());

  const subscribe = useCallback((listener: MicLevelListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!stream || typeof AudioContext === "undefined") return;

    let context: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode;
    let analyser: AnalyserNode;
    try {
      context = new AudioContext();
      if (context.state === "suspended" && typeof context.resume === "function") {
        void context.resume().catch(() => {});
      }
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
    } catch {
      // Browser refused another AudioContext or stream had no audio track; degrade cleanly without mic reactions.
      void context?.close().catch(() => {});
      return;
    }
    const activeContext = context;
    const samples = new Uint8Array(analyser.fftSize);

    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / samples.length);
      // Square root spreads out the quiet end, where speech mostly sits.
      const next = Math.min(100, Math.round(Math.sqrt(rms) * 100));
      setLevel(next);
      for (const listener of listenersRef.current) listener(next);
    }, 100);

    return () => {
      clearInterval(timer);
      source.disconnect();
      void activeContext.close().catch(() => {});
      setLevel(0);
    };
  }, [stream]);

  return { level: stream ? level : 0, subscribe };
}
