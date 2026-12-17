import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { getStory, STORY_READINESS_LABELS } from "@/lib/stories";

import { StoryForm } from "../story-form";

import { DeleteStoryForm } from "./delete-story-form";

export default function StoryDetailPage({ params }: PageProps<"/stories/[id]">) {
  return (
    <Suspense fallback={null}>
      <StoryDetail params={params} />
    </Suspense>
  );
}

async function StoryDetail({ params }: Pick<PageProps<"/stories/[id]">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  const story = await getStory(user.id, id);
  if (!story) notFound();

  return (
    <div className="stack">
      <p>
        <Link href="/stories">← Story Bank</Link>
      </p>
      <div className="page-header">
        <h1>{story.title}</h1>
        <span className={`tag story-readiness story-readiness-${story.readiness}`}>
          {STORY_READINESS_LABELS[story.readiness]}
        </span>
      </div>

      <StoryForm mode="edit" story={story} />
      <DeleteStoryForm storyId={story.id} />
    </div>
  );
}
