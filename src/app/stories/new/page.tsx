import Link from "next/link";
import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { isCompetencyId, type CompetencyId } from "@/lib/competencies";

import { StoryForm } from "../story-form";

export default function NewStoryPage({ searchParams }: PageProps<"/stories/new">) {
  return (
    <Suspense fallback={null}>
      <NewStory searchParams={searchParams} />
    </Suspense>
  );
}

async function NewStory({ searchParams }: Pick<PageProps<"/stories/new">, "searchParams">) {
  await requireUser();
  const { competency } = await searchParams;
  const rawCompetencies = Array.isArray(competency) ? competency : competency ? [competency] : [];
  const initialCompetencies: CompetencyId[] = [...new Set(rawCompetencies.filter(isCompetencyId))];

  return (
    <div className="stack">
      <p>
        <Link href="/stories">← Story Bank</Link>
      </p>
      <h1>Add a story</h1>
      <StoryForm mode="create" initialCompetencies={initialCompetencies} />
    </div>
  );
}
