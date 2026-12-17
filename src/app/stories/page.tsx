import Link from "next/link";
import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { COMPETENCY_BY_ID, isCompetencyId } from "@/lib/competencies";
import { listStories, STORY_READINESS_LABELS } from "@/lib/stories";

export default function StoriesPage() {
  return (
    <Suspense fallback={null}>
      <StoryBank />
    </Suspense>
  );
}

async function StoryBank() {
  const user = await requireUser();
  const rows = await listStories(user.id);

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
    </div>
  );
}
