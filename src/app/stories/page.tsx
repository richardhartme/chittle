import Link from "next/link";
import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { COMPETENCY_BY_ID, isCompetencyId } from "@/lib/competencies";
import { getStoryBankCoverage, STORY_READINESS_LABELS } from "@/lib/stories";

import { CoverageMatrix, type CoverageRole } from "./coverage-matrix";

export default function StoriesPage({ searchParams }: PageProps<"/stories">) {
  return (
    <Suspense fallback={null}>
      <StoryBank searchParams={searchParams} />
    </Suspense>
  );
}

async function StoryBank({ searchParams }: Pick<PageProps<"/stories">, "searchParams">) {
  const user = await requireUser();
  const params = await searchParams;
  const roleParam = typeof params.role === "string" ? params.role : null;
  const { stories: rows, targetRoles, selectedRole, matrix } = await getStoryBankCoverage(user.id, roleParam);

  const coverageStories = rows.map((story) => ({
    id: story.id,
    title: story.title,
    competencies: story.competencies,
    readiness: story.readiness,
    takeCount: story.takeCount,
    bestScore: story.bestScore,
  }));

  const coverageRoles: CoverageRole[] = targetRoles.map((role) => ({
    id: role.id,
    title: role.title,
    company: role.company,
    seniorityLevel: role.seniorityLevel,
    roleBrief: role.roleBrief,
  }));

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Story Bank</h1>
          <p className="muted">Your reusable STAR stories, ready to adapt to any interview question.</p>
        </div>
        <Link href="/stories/new" className="button primary">
          Add a story
        </Link>
      </div>

      <CoverageMatrix
        key={selectedRole?.id ?? "all"}
        stories={coverageStories}
        targetRoles={coverageRoles}
        initialRoleId={selectedRole?.id ?? null}
        initialMatrix={matrix}
      />

      <section className="stack" aria-labelledby="all-stories-heading">
        <h2 id="all-stories-heading">Your stories</h2>
        {rows.length === 0 ? (
          <p className="muted">
            No stories yet. <Link href="/stories/new">Add your first story.</Link>
          </p>
        ) : (
          <ul className="story-list">
            {rows.map((story) => {
              const competencies = story.competencies.filter(isCompetencyId);
              return (
                <li key={story.id} className="card">
                  <Link href={`/stories/${story.id}`} className="story-card-link">
                    <div className="story-card-header">
                      <strong>{story.title}</strong>
                      <span className={`tag story-readiness story-readiness-${story.readiness}`}>
                        {STORY_READINESS_LABELS[story.readiness]}
                      </span>
                    </div>
                    {competencies.length > 0 ? (
                      <div className="story-tags">
                        {competencies.map((id) => (
                          <span key={id} className="tag">
                            {COMPETENCY_BY_ID[id].label}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="muted">No competencies tagged yet</p>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
