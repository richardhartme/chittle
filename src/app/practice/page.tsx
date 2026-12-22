import { asc } from "drizzle-orm";
import { Suspense } from "react";

import { db } from "@/db";
import { categories } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { parseSetup, setupKey, sortCategories } from "@/lib/practice";
import { listTargetRoles } from "@/lib/roles";
import { listStories } from "@/lib/stories";
import { findTopic } from "@/lib/topics/next-topic";

import { type InitialSetup, SetupForm } from "./setup-form";

export default function PracticePage({ searchParams }: PageProps<"/practice">) {
  return (
    <Suspense fallback={null}>
      <Practice searchParams={searchParams} />
    </Suspense>
  );
}

async function Practice({ searchParams }: Pick<PageProps<"/practice">, "searchParams">) {
  const user = await requireUser();
  // Coming back from the record page carries the setup in the query, so the form starts from it.
  const { topicId, speakSeconds, mode, storyId, targetRoleId, interviewer } = parseSetup(await searchParams);

  const [rows, topic, userStories, roles] = await Promise.all([
    db.select({ slug: categories.slug, name: categories.name }).from(categories).orderBy(asc(categories.name)),
    // Another user's custom topic is treated as unknown, so the form starts empty.
    topicId ? findTopic(user.id, topicId) : null,
    listStories(user.id),
    listTargetRoles(user.id),
  ]);

  // Another user's story or Target Role is treated as unknown, so it is never preselected.
  const initialStory = storyId ? userStories.find((s) => s.id === storyId) : undefined;
  const validRoleId = targetRoleId && roles.some((r) => r.id === targetRoleId) ? targetRoleId : undefined;

  const initial: InitialSetup = {
    category: topic?.category,
    topic: topic ? { id: topic.id, text: topic.text } : undefined,
    speakSeconds,
    mode,
    storyId: initialStory?.id,
    targetRoleId: validRoleId,
    interviewer,
  };

  const stories = userStories.map((story) => ({ id: story.id, title: story.title }));

  return (
    <>
      <h1>Practise</h1>
      <p className="muted">Choose an interview category and question, then record your answer.</p>
      {/* Keyed so a different setup in the URL starts the form afresh rather than reusing a hidden one. */}
      <SetupForm
        key={setupKey({
          topicId,
          speakSeconds,
          mode,
          storyId: initialStory?.id,
          targetRoleId: validRoleId,
          interviewer,
        })}
        categories={sortCategories(rows)}
        stories={stories}
        targetRoles={roles.map(({ id, title, company }) => ({ id, title, company }))}
        initial={initial}
      />
    </>
  );
}
