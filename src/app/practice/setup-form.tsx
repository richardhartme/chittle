"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import {
  CUSTOM_TOPIC_LENGTH,
  DEFAULT_SPEAK_SECONDS,
  isMode,
  type Mode,
  SPEAK_TIMES,
  type SpeakSeconds,
  setupHref,
  type StorySummary,
  targetRoleLabel,
  type TargetRoleSummary,
  type TopicSummary,
} from "@/lib/practice";

/** A setup to start from, e.g. when coming back from the record page. Every field is optional. */
export type InitialSetup = {
  category?: string;
  topic?: TopicSummary;
  speakSeconds?: SpeakSeconds;
  mode?: Mode;
  storyId?: string;
  targetRoleId?: string;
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

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "video", label: "Video and audio" },
  { value: "audio", label: "Audio only" },
];

const speakTimeLabel = (seconds: SpeakSeconds) => (seconds === null ? "Unlimited" : `${seconds / 60} min`);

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

  // Load the topics the user can choose from: the shared ones and their own custom ones. Refreshed
  // after a roll, which may generate new ones.
  useEffect(() => {
    let cancelled = false;
    if (!category) return;

    const show = (data: { topics?: TopicSummary[]; customTopics?: TopicSummary[] }) => {
      if (cancelled) return;
      setCategoryTopics(data.topics ?? []);
      setCustomTopics(data.customTopics ?? []);
    };
    fetch(`/api/topics?${new URLSearchParams({ category })}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then(show)
      .catch(() => show({}));

    return () => {
      cancelled = true;
    };
  }, [category, topicsRefresh]);

  async function fetchTopic(topicId?: string) {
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
      });
      const data = await res.json();
      if (!res.ok) {
        setTopicError(data.error ?? "Couldn't get a question.");
        return;
      }
      setTopic(data.topic);
      if (!topicId) setTopicsRefresh((n) => n + 1);
    } catch {
      setTopicError("Couldn't get a question. Check your connection and try again.");
    } finally {
      setLoadingTopic(false);
    }
  }

  // Saves what the user wrote as a custom topic in the chosen category, then uses it.
  async function saveCustomTopic() {
    setSavingTopic(true);
    setTopicError(null);
    try {
      const res = await fetch("/api/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, text: customText }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTopicError(data.error ?? "Couldn't save your question.");
        return;
      }
      setTopic(data.topic);
      setCustomTopics((current) => [data.topic, ...current]);
      closeWriter();
    } catch {
      setTopicError("Couldn't save your question. Check your connection and try again.");
    } finally {
      setSavingTopic(false);
    }
  }

  function closeWriter() {
    setWriting(false);
    setCustomText("");
  }

  function continueToRecord() {
    if (!topic) return;
    const setup = {
      topicId: topic.id,
      speakSeconds,
      mode,
      ...(storyId ? { storyId } : {}),
      targetRoleId: targetRoleId || undefined,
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
          <select
            value={category}
            onChange={(event) => (setCategory(event.target.value), setTopic(null), setTopicError(null))}
          >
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
              onChange={(event) => event.target.value && fetchTopic(event.target.value)}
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
        <button onClick={() => fetchTopic()} disabled={busy || !category}>
          {loadingTopic ? "Finding a question…" : topic ? "Get another question" : "Get an interview question"}
        </button>
        {!writing && (
          <button onClick={() => (setWriting(true), setTopicError(null))} disabled={busy || !category}>
            Write your own question
          </button>
        )}
      </div>

      {writing && (
        <form className="stack" onSubmit={(event) => (event.preventDefault(), saveCustomTopic())}>
          <label>
            Your question
            <input
              type="text"
              value={customText}
              maxLength={CUSTOM_TOPIC_LENGTH.max}
              placeholder="Tell me about a time you disagreed with a technical or product decision"
              autoFocus
              onChange={(event) => setCustomText(event.target.value)}
            />
          </label>
          <div className="row">
            <button type="submit" disabled={busy || customText.trim().length < CUSTOM_TOPIC_LENGTH.min}>
              {savingTopic ? "Saving…" : "Use this question"}
            </button>
            <button type="button" className="link-button" onClick={closeWriter}>
              Cancel
            </button>
          </div>
        </form>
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
      <div className="row setup-options">
        <fieldset className="choices speak-times">
          <legend>Speaking time</legend>
          {SPEAK_TIMES.map((seconds) => (
            <button
              key={String(seconds)}
              type="button"
              aria-pressed={speakSeconds === seconds}
              onClick={() => setSpeakSeconds(seconds)}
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
                onChange={() => (setChosenMode(option.value), storeMode(option.value))}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
      </div>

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
