import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";

import { MAX_TOTAL } from "@/lib/assessment/dimensions";
import type { AssessmentState } from "@/lib/assessment/status";
import { requireUser } from "@/lib/auth/session";
import { formatDate, formatDuration } from "@/lib/format";
import { recordingMode } from "@/lib/practice";
import { getStory, getStoryTakeHistory, STORY_READINESS_LABELS } from "@/lib/stories";

import { rehearseStoryAction } from "../actions";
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

  const history = await getStoryTakeHistory(user.id, story.id);

  return (
    <div className="stack">
      <p>
        <Link href="/stories">← Story Bank</Link>
      </p>
      <div className="page-header">
        <div>
          <h1>{story.title}</h1>
          <span className={`tag story-readiness story-readiness-${story.readiness}`}>
            {STORY_READINESS_LABELS[story.readiness]}
          </span>
        </div>
        <div className="row story-actions">
          <form action={rehearseStoryAction}>
            <input type="hidden" name="storyId" value={story.id} />
            <button className="primary">Rehearse this story</button>
          </form>
          <Link href={`/practice?story=${story.id}`} className="button">
            Practise with a question
          </Link>
        </div>
      </div>

      <section className="card stack" aria-label="Take history">
        <div className="story-card-header">
          <h2>Takes</h2>
          {history.takeCount > 0 && (
            <p className="muted story-take-summary">
              {history.takeCount === 1 ? "1 take" : `${history.takeCount} takes`}
              {history.bestScore !== null ? ` · Best score: ${history.bestScore}/${MAX_TOTAL}` : " · Not scored yet"}
            </p>
          )}
        </div>

        {history.scoreProgression.length >= 2 && (
          <div className="story-score-progression" aria-label="Scores over time">
            <span className="muted">Scores over time:</span>
            <span className="story-score-trail">
              {history.scoreProgression.map((point, index) => (
                <Fragment key={point.recordingId}>
                  {index > 0 && (
                    <span className="muted" aria-hidden="true">
                      →
                    </span>
                  )}
                  <Link href={`/library/${point.recordingId}`}>{point.score}</Link>
                </Fragment>
              ))}
            </span>
          </div>
        )}

        {history.takes.length === 0 ? (
          <p className="muted">
            No takes yet. Rehearse this story directly or attach it to an interview question on Practise.
          </p>
        ) : (
          <ul className="recording-list">
            {history.takes.map((take) => (
              <li key={take.id} className="card">
                <Link href={`/library/${take.id}`}>
                  <strong>{take.angleLabel}</strong>
                  <div className="muted">
                    <span className="tag">{take.isFreeRehearsal ? "Free rehearsal" : take.categoryName}</span>
                    <span className="tag">{recordingMode(take.mimeType) === "audio" ? "Audio" : "Video"}</span>
                    {formatDate(take.createdAt)} · {formatDuration(take.durationSeconds)}
                    {takeAssessmentLabel(take.assessmentStatus, take.totalScore)}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <StoryForm mode="edit" story={story} />
      <DeleteStoryForm storyId={story.id} />
    </div>
  );
}

function takeAssessmentLabel(status: AssessmentState["status"], totalScore: number | null) {
  if (status === "pending") return " · Analysing…";
  if (status === "failed") return " · Assessment failed";
  if (status === "none") return " · Not assessed";
  if (status === "done" && totalScore !== null) return ` · ${totalScore}/${MAX_TOTAL}`;
  return null;
}
