"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { formatDuration } from "@/lib/format";
import {
  DEFAULT_VIRTUAL_INTERVIEWER,
  type Mode,
  setupHref,
  type SpeakSeconds,
  type StoryCueCard,
  targetRoleLabel,
  type TargetRoleSummary,
  type TopicSummary,
} from "@/lib/practice";

import { readStoredInterviewer, storeInterviewer, subscribeToStorage } from "../preferences";

import { LevelMeter } from "./level-meter";
import { SpeakingTimer } from "./speaking-timer";
import { StoryCueCardPanel } from "./story-cue-card-panel";
import { useMicLevel } from "./use-mic-level";
import {
  INTERVIEWER_BACKGROUNDS,
  INTERVIEWERS,
  pickRandomBackgroundIndex,
  pickRandomInterviewerIndex,
  VirtualInterviewerBackdrop,
} from "./virtual-interviewer-stage";

type Phase = "ready" | "recording" | "uploading";
type Devices = "pending" | "ready" | "unavailable";

type Props = {
  topic: TopicSummary;
  story?: StoryCueCard | null;
  speakSeconds: SpeakSeconds;
  mode: Mode;
  targetRole?: TargetRoleSummary | null;
  interviewer?: boolean;
};

// Preferred first; the browser's default is used if none are supported.
const MIME_CANDIDATES: Record<Mode, string[]> = {
  video: ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"],
  audio: ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"],
};

function pickMimeType(mode: Mode): string | undefined {
  return MIME_CANDIDATES[mode].find((type) => MediaRecorder.isTypeSupported(type));
}

export function RecordSession({ topic, story = null, speakSeconds, mode, targetRole = null, interviewer }: Props) {
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>("ready");
  const [devices, setDevices] = useState<Devices>("pending");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [deviceAttempt, setDeviceAttempt] = useState(0);
  const [chosenInterviewer, setChosenInterviewer] = useState<boolean | null>(interviewer ?? null);
  const storedInterviewer = useSyncExternalStore(subscribeToStorage, readStoredInterviewer, () => null);
  const resolvedInterviewer = chosenInterviewer ?? storedInterviewer;
  const interviewerEnabled = resolvedInterviewer ?? DEFAULT_VIRTUAL_INTERVIEWER;
  const [interviewerIndex, setInterviewerIndex] = useState(pickRandomInterviewerIndex);
  const [backgroundIndex, setBackgroundIndex] = useState(() => pickRandomBackgroundIndex());
  const [selfViewHidden, setSelfViewHidden] = useState(false);

  // False during SSR and hydration, true afterwards. The <video> is only rendered once hydrated so
  // browser extensions that inject markup around videos (e.g. Video Speed Controller) can't cause a
  // hydration mismatch.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const isActiveRef = useRef(false);
  const startedAtRef = useRef(0);
  const finishedRef = useRef<{ blob: Blob; durationSeconds: number } | null>(null);

  // Open the devices this mode needs: camera and microphone for video, the microphone alone for audio.
  useEffect(() => {
    let cancelled = false;
    isActiveRef.current = true;

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      queueMicrotask(() => !cancelled && setDevices("unavailable"));
      return () => {
        cancelled = true;
        isActiveRef.current = false;
      };
    }

    navigator.mediaDevices
      .getUserMedia(mode === "video" ? { video: true, audio: true } : { audio: true })
      .then((mediaStream) => {
        if (cancelled) return mediaStream.getTracks().forEach((track) => track.stop());
        streamRef.current = mediaStream;
        setStream(mediaStream);
        setDevices("ready");
      })
      .catch(() => !cancelled && setDevices("unavailable"));

    return () => {
      cancelled = true;
      isActiveRef.current = false;

      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;

      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") recorder.stop();
        recorderRef.current = null;
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
      // With cacheComponents, navigating away hides the page rather than unmounting it, so state survives
      // while this cleanup runs. Reset it so the stream is re-attached and recording state is clean on return.
      setDevices("pending");
      setPhase("ready");
      setUploadError(null);
      setRecordError(null);
    };
  }, [mode, deviceAttempt]);

  // Attach the stream once the <video> exists, and detach it when the stream clears or the view hides.
  useEffect(() => {
    const video = videoRef.current;
    if (!hydrated || !video) return;
    video.srcObject = stream;
    return () => {
      video.srcObject = null;
    };
  }, [hydrated, stream]);

  const upload = useCallback(
    async (blob: Blob, durationSeconds: number) => {
      uploadAbortRef.current?.abort();
      const controller = new AbortController();
      uploadAbortRef.current = controller;

      setPhase("uploading");
      setUploadError(null);
      try {
        const query = new URLSearchParams({ topicId: topic.id, durationSeconds: String(durationSeconds) });
        if (story) query.set("storyId", story.id);
        if (targetRole) query.set("targetRoleId", targetRole.id);
        const res = await fetch(`/api/recordings?${query}`, {
          method: "POST",
          headers: { "Content-Type": blob.type || `${mode}/webm` },
          body: blob,
          signal: controller.signal,
        });
        if (controller.signal.aborted || !isActiveRef.current) return;
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted || !isActiveRef.current) return;
        if (!res.ok) throw new Error(data.error ?? "The upload failed.");
        router.push(`/library/${data.id}`);
      } catch (err) {
        if (controller.signal.aborted || !isActiveRef.current) return;
        setUploadError(err instanceof Error ? err.message : "The upload failed.");
      } finally {
        if (uploadAbortRef.current === controller) uploadAbortRef.current = null;
      }
    },
    [router, topic.id, story, mode, targetRole],
  );

  const deviceNames = mode === "video" ? "camera and microphone" : "microphone";

  function startRecording() {
    const activeStream = streamRef.current;
    if (!activeStream) return;

    setRecordError(null);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(activeStream, { mimeType: pickMimeType(mode) });
    recorder.ondataavailable = (event) => event.data.size > 0 && chunks.push(event.data);
    recorder.onstop = () => {
      if (recorderRef.current === recorder) recorderRef.current = null;
      if (!isActiveRef.current) return;
      const blob = new Blob(chunks, { type: recorder.mimeType });
      const durationSeconds = Math.round((Date.now() - startedAtRef.current) / 1000);
      finishedRef.current = { blob, durationSeconds };
      void upload(blob, durationSeconds);
    };
    recorder.onerror = () => {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors when the recorder has already failed.
        }
      }
      if (recorderRef.current === recorder) recorderRef.current = null;
      if (!isActiveRef.current) return;
      setPhase("ready");
      setRecordError(`Recording stopped unexpectedly. Check your ${deviceNames} and try again.`);
    };

    recorderRef.current = recorder;
    finishedRef.current = null;
    startedAtRef.current = Date.now();
    setStartedAt(startedAtRef.current);
    recorder.start(1000);
    setPhase("recording");
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function retryDevices() {
    setDevices("pending");
    setDeviceAttempt((n) => n + 1);
  }

  function toggleInterviewer() {
    const next = !interviewerEnabled;
    setChosenInterviewer(next);
    storeInterviewer(next);
  }

  function switchInterviewer() {
    setInterviewerIndex((index) => (index + 1) % INTERVIEWERS.length);
    setBackgroundIndex((index) => pickRandomBackgroundIndex(index));
  }

  const showStage = devices === "ready" && interviewerEnabled;
  const persona = INTERVIEWERS[interviewerIndex];
  const background = INTERVIEWER_BACKGROUNDS[backgroundIndex];
  const needsMicLevel = Boolean(stream && devices === "ready" && (mode === "audio" || showStage));
  const mic = useMicLevel(needsMicLevel ? stream : null);
  const backdrop = showStage && (
    <VirtualInterviewerBackdrop
      persona={persona}
      background={background}
      company={targetRole?.company}
      subscribeMicLevel={mic.subscribe}
      isRecording={phase === "recording"}
    />
  );

  return (
    <div className="stack">
      <div className="card stack record-media-card">
        {devices === "ready" && phase !== "uploading" && (
          <div className="row record-media-controls">
            <button
              type="button"
              className="interviewer-toggle"
              aria-pressed={interviewerEnabled}
              onClick={toggleInterviewer}
            >
              Virtual Interviewer
            </button>
            {interviewerEnabled && phase === "ready" && (
              <button type="button" className="interviewer-switch" onClick={switchInterviewer}>
                Switch interviewer
              </button>
            )}
          </div>
        )}
        {mode === "video" && (
          <div className={showStage ? "interviewer-stage" : "video-stage"} hidden={devices !== "ready"}>
            {backdrop}
            <div
              className={showStage ? "interviewer-pip" : undefined}
              data-self-view-hidden={showStage && selfViewHidden ? "true" : undefined}
            >
              {hydrated && (
                <video
                  ref={videoRef}
                  className={showStage ? "preview interviewer-pip-video" : "preview"}
                  autoPlay
                  muted
                  playsInline
                  hidden={devices !== "ready" || (showStage && selfViewHidden)}
                />
              )}
              {showStage && (
                <button
                  type="button"
                  className="interviewer-pip-toggle"
                  onClick={() => setSelfViewHidden((hidden) => !hidden)}
                >
                  {selfViewHidden ? "Show self-view" : "Hide self-view"}
                </button>
              )}
            </div>
          </div>
        )}
        {mode === "audio" && devices === "ready" && stream && (
          <div className={showStage ? "interviewer-stage" : undefined}>
            {backdrop}
            <div className={showStage ? "interviewer-corner-meter" : undefined}>
              <LevelMeter level={mic.level} compact={showStage} />
            </div>
          </div>
        )}
        {devices === "pending" && <p className="muted">Waiting for {deviceNames} access…</p>}
        {devices === "unavailable" && (
          <div className="stack">
            <p className="error">
              Chittle needs {deviceNames} access to record. Allow access in your browser, then try again.
            </p>
            <div>
              <button onClick={retryDevices}>Try again</button>
            </div>
          </div>
        )}
      </div>

      <div className="card stack">
        {targetRole && (
          <div>
            <span className="tag">{targetRoleLabel(targetRole)}</span>
          </div>
        )}
        <p className="topic">{topic.text}</p>

        {phase === "ready" && (
          <p className="muted">
            {speakSeconds === null ? "No time limit" : `Speaking time: ${formatDuration(speakSeconds)}`}
          </p>
        )}

        {phase === "recording" && <SpeakingTimer startedAt={startedAt} speakSeconds={speakSeconds} />}

        {phase === "ready" && recordError && <p className="error">{recordError}</p>}

        {phase === "ready" && (
          <div className="row">
            <button className="primary" onClick={startRecording} disabled={devices !== "ready"}>
              Start recording
            </button>
            <Link
              href={setupHref("/practice", {
                topicId: topic.id,
                speakSeconds,
                mode,
                ...(story ? { storyId: story.id } : {}),
                targetRoleId: targetRole?.id,
                ...(resolvedInterviewer !== null ? { interviewer: resolvedInterviewer } : {}),
              })}
            >
              Change setup
            </Link>
          </div>
        )}

        {phase === "recording" && (
          <div>
            <button className="primary" onClick={stopRecording}>
              Stop and save
            </button>
          </div>
        )}

        {phase === "uploading" &&
          (uploadError ? (
            <>
              <p className="error">Couldn&apos;t save your recording. {uploadError}</p>
              <div className="row">
                <button
                  className="primary"
                  onClick={() =>
                    finishedRef.current && upload(finishedRef.current.blob, finishedRef.current.durationSeconds)
                  }
                >
                  Try saving again
                </button>
              </div>
            </>
          ) : (
            <p>Saving your recording…</p>
          ))}
      </div>

      {story && <StoryCueCardPanel story={story} />}
    </div>
  );
}
