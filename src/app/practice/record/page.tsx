import { redirect } from "next/navigation";
import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { DEFAULT_SPEAK_SECONDS, parseSetup } from "@/lib/practice";
import { getStory } from "@/lib/stories";
import { findTopic } from "@/lib/topics/next-topic";

import { RecordSession } from "./record-session";

export default function RecordPage({ searchParams }: PageProps<"/practice/record">) {
  return (
    <Suspense fallback={null}>
      <Record searchParams={searchParams} />
    </Suspense>
  );
}

async function Record({ searchParams }: Pick<PageProps<"/practice/record">, "searchParams">) {
  const user = await requireUser();
  const { topicId, speakSeconds = DEFAULT_SPEAK_SECONDS, mode = "video", storyId } = parseSetup(await searchParams);
  if (!topicId) redirect("/practice");

  // Another user's custom topic or story is treated as unknown.
  const [found, foundStory] = await Promise.all([
    findTopic(user.id, topicId),
    storyId ? getStory(user.id, storyId) : null,
  ]);
  if (!found) redirect("/practice");
  const topic = { id: found.id, text: found.text };
  const story = foundStory ? { id: foundStory.id, title: foundStory.title } : null;

  return (
    <>
      <h1>Record</h1>
      {/* Keyed so a different setup starts a fresh session rather than reusing a hidden one. */}
      <RecordSession
        key={`${topic.id}-${speakSeconds}-${mode}-${story?.id ?? ""}`}
        topic={topic}
        story={story}
        speakSeconds={speakSeconds}
        mode={mode}
      />
    </>
  );
}
