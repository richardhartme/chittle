"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  DEFAULT_SPEAK_SECONDS,
  isMode,
  type Mode,
  readStoredInterviewer,
  type SpeakSeconds,
  setupHref,
  storeInterviewer,
  type StorySummary,
  targetRoleLabel,
  type TargetRoleSummary,
  type TopicSummary,
} from "@/lib/practice";

import { CustomTopicWriter } from "./custom-topic-writer";
import { RecordingOptions } from "./recording-options";

/** A setup to start from, e.g. when coming back from the record page. Every field is optional. */
export type InitialSetup = {
  category?: string;
  topic?: TopicSummary;
  speakSeconds?: SpeakSeconds;
  mode?: Mode;
  storyId?: string;
  targetRoleId?: string;
  interviewer?: boolean;
};

type Props = {
  categories: { slug: string; name: string }[];
  stories?: StorySummary[];
  targetRoles?: TargetRoleSummary[];
  initial?: InitialSetup;
};

const MODE_KEY = "chittle:practice-mode";

// The last mode chosen in this browser. Storage can be unavailable (private windows, blocked site
// data), so every access is guarded and the form falls back to video.
function readStoredMode(): Mode | null {
  try {
    const value = localStorage.getItem(MODE_KEY);
    return isMode(value) ? value : null;
  } catch {
    return null;
  }
}

function storeMode(mode: Mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Not remembered; the choice still applies to this session.
  }
}

function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function SetupForm({ categories, stories = [], targetRoles = [], initial = {} }: Props) {
  const router = useRouter();

  const [category, setCategory] = useState(initial.category ?? categories[0]?.slug ?? "");
  const [targetRoleId, setTargetRoleId] = useState(initial.targetRoleId ?? "");
  const [topic, setTopic] = useState<TopicSummary | null>(initial.topic ?? null);
  const [storyId, setStoryId] = useState(initial.storyId ?? "");
  const [topicError, setTopicError] = useState<string | null>(null);
  const [loadingTopic, setLoadingTopic] = useState(false);
  const [categoryTopics, setCategoryTopics] = useState<TopicSummary[]>([]);
  const [customTopics, setCustomTopics] = useState<TopicSummary[]>([]);
  const [topicsRefresh, setTopicsRefresh] = useState(0);
  // Writing a custom topic: whether the field is open, what's in it, and whether it's being saved.
  const [writing, setWriting] = useState(false);
  const [customText, setCustomText] = useState("");
  const [savingTopic, setSavingTopic] = useState(false);
  const busy = loadingTopic || savingTopic;
  // Null is a real choice (no time limit), so only a missing speaking time falls back to the default.
  const [speakSeconds, setSpeakSeconds] = useState<SpeakSeconds>(
    initial.speakSeconds === undefined ? DEFAULT_SPEAK_SECONDS : initial.speakSeconds,
  );
  // The mode given in the setup wins over the one remembered in this browser.
  const [chosenMode, setChosenMode] = useState<Mode | null>(initial.mode ?? null);
  const storedMode = useSyncExternalStore(subscribeToStorage, readStoredMode, () => null);
  const mode = chosenMode ?? storedMode ?? "video";
  // Virtual Interviewer defaults to off; an explicit setup value wins over browser storage.
  const [chosenInterviewer, setChosenInterviewer] = useState<boolean | null>(initial.interviewer ?? null);
  const storedInterviewer = useSyncExternalStore(subscribeToStorage, readStoredInterviewer, () => null);
  const interviewer = chosenInterviewer ?? storedInterviewer ?? false;

  // Tracks in-flight topic mutations (`fetchTopic` / `saveCustomTopic`) so switching Category or
  // unmounting discards stale responses instead of overwriting the current Category's state.
  const requestSeqRef = useRef(0);
  const requestAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
    };
  }, []);

  // Load the topics the user can choose from: the shared ones and their own custom ones. Refreshed
  // after a roll, which may generate new ones.
  useEffect(() => {
    if (!category) return;
    const controller = new AbortController();

    const show = (data: { topics?: TopicSummary[]; customTopics?: TopicSummary[] }) => {
      if (controller.signal.aborted) return;
      setCategoryTopics(data.topics ?? []);
      setCustomTopics(data.customTopics ?? []);
    };
    fetch(`/api/topics?${new URLSearchParams({ category })}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json().catch(() => ({})) : {}))
      .then(show)
      .catch(() => show({}));

    return () => {
      controller.abort();
    };
  }, [category, topicsRefresh]);

  function beginTopicRequest() {
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    const seq = ++requestSeqRef.current;
    return { seq, controller };
  }

  function handleCategoryChange(nextCategory: string) {
    requestSeqRef.current += 1;
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    setLoadingTopic(false);
    setSavingTopic(false);
    setCategory(nextCategory);
    setTopic(null);
    setTopicError(null);
    setCategoryTopics([]);
    setCustomTopics([]);
  }

  async function fetchTopic(topicId?: string) {
    const { seq, controller } = beginTopicRequest();
    setLoadingTopic(true);
    setTopicError(null);
    try {
      const res = await fetch("/api/topics/next", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          ...(topicId ? { topicId } : targetRoleId ? { targetRoleId } : {}),
        }),
        signal: controller.signal,
      });
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      const data = (await res.json().catch(() => ({}))) as { topic?: TopicSummary; error?: string };
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      if (!res.ok || !data.topic) {
        setTopicError(data.error ?? "Couldn't get a question.");
        return;
      }
      setTopic(data.topic);
      if (!topicId) setTopicsRefresh((n) => n + 1);
    } catch {
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      setTopicError("Couldn't get a question. Check your connection and try again.");
    } finally {
      if (seq === requestSeqRef.current) setLoadingTopic(false);
    }
  }

  // Saves what the user wrote as a custom topic in the chosen category, then uses it.
  async function saveCustomTopic() {
    const { seq, controller } = beginTopicRequest();
    setSavingTopic(true);
    setTopicError(null);
    try {
      const res = await fetch("/api/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, text: customText }),
        signal: controller.signal,
      });
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      const data = (await res.json().catch(() => ({}))) as { topic?: TopicSummary; error?: string };
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      if (!res.ok || !data.topic) {
        setTopicError(data.error ?? "Couldn't save your question.");
        return;
      }
      const created = data.topic;
      setTopic(created);
      setCustomTopics((current) => [created, ...current]);
      closeWriter();
    } catch {
      if (seq !== requestSeqRef.current || controller.signal.aborted) return;
      setTopicError("Couldn't save your question. Check your connection and try again.");
    } finally {
      if (seq === requestSeqRef.current) setSavingTopic(false);
    }
  }

  function closeWriter() {
    setWriting(false);
    setCustomText("");
  }

  function openWriter() {
    setWriting(true);
    setTopicError(null);
  }

  function handleModeChange(nextMode: Mode) {
    setChosenMode(nextMode);
    storeMode(nextMode);
  }

  function handleInterviewerChange(nextInterviewer: boolean) {
    setChosenInterviewer(nextInterviewer);
    storeInterviewer(nextInterviewer);
  }

  function continueToRecord() {
    if (!topic) return;
    const setup = {
      topicId: topic.id,
      speakSeconds,
      mode,
      ...(storyId ? { storyId } : {}),
      targetRoleId: targetRoleId || undefined,
      interviewer,
    };
    // Save the setup in this page's history entry, so going back restores it even after a reload.
    window.history.replaceState(null, "", setupHref("/practice", setup));
    router.push(setupHref("/practice/record", setup));
  }

  return (
    <div className="card stack">
      {/* What to speak about: the category, optional Target Role, then a topic from it or a random one. */}
      <div className="row topic-pickers">
        <label>
          Target Role
          <select value={targetRoleId} onChange={(event) => setTargetRoleId(event.target.value)}>
            <option value="">General interview</option>
            {targetRoles.map((role) => (
              <option key={role.id} value={role.id}>
                {targetRoleLabel(role)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category
          <select value={category} onChange={(event) => handleCategoryChange(event.target.value)}>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {(categoryTopics.length > 0 || customTopics.length > 0) && (
          <label className="topic-picker">
            Question
            <select
              value={topic?.id ?? ""}
              disabled={busy}
              onChange={(event) => {
                if (event.target.value) void fetchTopic(event.target.value);
              }}
            >
              <option value="" disabled>
                Choose a question…
              </option>
              {/* The user's own topics come first, grouped, once they have any in this category. */}
              {customTopics.length > 0 ? (
                <>
                  <optgroup label="Your questions">{topicOptions(customTopics)}</optgroup>
                  {categoryTopics.length > 0 && (
                    <optgroup label="All questions">{topicOptions(categoryTopics)}</optgroup>
                  )}
                </>
              ) : (
                topicOptions(categoryTopics)
              )}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <button onClick={() => void fetchTopic()} disabled={busy || !category}>
          {loadingTopic ? "Finding a question…" : topic ? "Get another question" : "Get an interview question"}
        </button>
        {!writing && (
          <button onClick={openWriter} disabled={busy || !category}>
            Write your own question
          </button>
        )}
      </div>

      {writing && (
        <CustomTopicWriter
          text={customText}
          onTextChange={setCustomText}
          saving={savingTopic}
          busy={busy}
          onSubmit={() => void saveCustomTopic()}
          onCancel={closeWriter}
        />
      )}

      {topic ? (
        <p className="topic">{topic.text}</p>
      ) : (
        <p className="muted">Choose an interview question from the list, or get one at random.</p>
      )}
      {topicError && <p className="error">{topicError}</p>}

      {stories.length > 0 && (
        <label>
          Story (optional)
          <select value={storyId} onChange={(event) => setStoryId(event.target.value)}>
            <option value="">No story</option>
            {stories.map((story) => (
              <option key={story.id} value={story.id}>
                {story.title}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* How to record it. */}
      <RecordingOptions
        speakSeconds={speakSeconds}
        onSpeakSecondsChange={setSpeakSeconds}
        mode={mode}
        onModeChange={handleModeChange}
        interviewer={interviewer}
        onInterviewerChange={handleInterviewerChange}
      />

      <div className="row">
        <button className="primary" onClick={continueToRecord} disabled={!topic || busy}>
          Continue
        </button>
      </div>
    </div>
  );
}

function topicOptions(topics: TopicSummary[]) {
  return topics.map((t) => (
    <option key={t.id} value={t.id}>
      {t.text}
    </option>
  ));
}
