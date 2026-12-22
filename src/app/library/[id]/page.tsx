import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { assessRecording } from "@/app/library/actions";
import { db } from "@/db";
import { assessments, type Recording, recordings, stories, targetRoles, topics, transcripts } from "@/db/schema";
import { DIMENSION_KEYS, type DimensionKey } from "@/lib/assessment/dimensions";
import { previousAttempt } from "@/lib/assessment/previous-attempt";
import {
  assessmentStateColumns,
  dimensionScoreColumns,
  toAssessmentState,
  type AssessmentState,
} from "@/lib/assessment/status";
import { requireUser } from "@/lib/auth/session";
import { focusVotesOn } from "@/lib/focus-votes";
import { formatDate, formatDuration } from "@/lib/format";
import { isUuid } from "@/lib/forms";
import { practiceAgainHref, recordingMode, targetRoleLabel } from "@/lib/practice";
import { hasProviderKeys } from "@/lib/provider-keys";

import { AssessmentPoller } from "./assessment-poller";
import { AudioPlayer } from "./audio-player";
import { BarSignalCard } from "./bar-signal";
import { CoachInsightsCard } from "./coach-insights";
import { DeleteForm } from "./delete-form";
import { DimensionCards } from "./dimension-cards";
import { FollowUpQuestionsCard } from "./follow-up-questions";
import { OverallResult } from "./overall-result";
import { ReassessPanel } from "./reassess-panel";
import { SaveToStoryBank } from "./save-to-story-bank";
import { ScoreComposition } from "./score-composition";

export default function RecordingPage({ params }: PageProps<"/library/[id]">) {
  return (
    <Suspense fallback={null}>
      <Recording params={params} />
    </Suspense>
  );
}

async function Recording({ params }: Pick<PageProps<"/library/[id]">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const [[row], canAssess] = await Promise.all([
    db
      .select({
        recording: recordings,
        topic: topics.text,
        story: { id: stories.id, title: stories.title },
        targetRoleTitle: targetRoles.title,
        targetRoleCompany: targetRoles.company,
        assessment: assessmentStateColumns,
        scoringVersion: assessments.scoringVersion,
      })
      .from(recordings)
      .innerJoin(topics, eq(topics.id, recordings.topicId))
      .leftJoin(stories, and(eq(stories.id, recordings.storyId), eq(stories.userId, user.id)))
      .leftJoin(targetRoles, and(eq(targetRoles.id, recordings.targetRoleId), eq(targetRoles.userId, user.id)))
      .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
      .where(and(eq(recordings.id, id), eq(recordings.userId, user.id))),
    hasProviderKeys(user.id),
  ]);
  if (!row) notFound();

  const { recording, topic, story } = row;
  const assessment = toAssessmentState(row.assessment);
  const mode = recordingMode(recording.mimeType);
  const src = `/api/recordings/${recording.id}/file`;
  const targetRole = row.targetRoleTitle
    ? targetRoleLabel({ title: row.targetRoleTitle, company: row.targetRoleCompany })
    : null;

  return (
    <div className="stack">
      <p>
        <Link href="/library">← Library</Link>
      </p>
      <h1>{topic}</h1>
      <p className="muted">
        {targetRole && <span className="tag">{targetRole}</span>}
        {formatDate(recording.createdAt)} · {formatDuration(recording.durationSeconds)}
      </p>
      {/* A retake: its results compare against this one. */}
      <div className="row">
        <Link href={practiceAgainHref(recording)} className="button">
          Practise this topic again
        </Link>
        <SaveToStoryBank recordingId={recording.id} story={story} />
      </div>

      {mode === "audio" ? (
        <AudioPlayer src={src} durationSeconds={recording.durationSeconds} />
      ) : (
        <video controls preload="metadata" src={src} />
      )}

      <AssessmentPanel
        recording={recording}
        topic={topic}
        targetRole={targetRole}
        assessment={assessment}
        canAssess={canAssess}
      />

      {assessment.status === "done" && (
        <ReassessPanel recordingId={recording.id} scoringVersion={row.scoringVersion} canReassess={canAssess} />
      )}
      <DeleteForm recordingId={recording.id} />
    </div>
  );
}

async function AssessmentPanel({
  recording,
  topic,
  targetRole,
  assessment,
  canAssess,
}: {
  recording: Recording;
  topic: string;
  targetRole: string | null;
  assessment: AssessmentState;
  canAssess: boolean;
}) {
  const { id: recordingId, userId, durationSeconds } = recording;
  if (assessment.status === "pending") {
    return (
      <section className="card" aria-live="polite">
        <p>Analysing…</p>
        <AssessmentPoller recordingId={recordingId} status="pending" />
      </section>
    );
  }

  if (assessment.status === "done") {
    const [row] = await db
      .select({
        transcript: transcripts.text,
        audioSeconds: transcripts.audioSeconds,
        total: assessments.totalScore,
        scores: dimensionScoreColumns,
        result: assessments.result,
      })
      .from(assessments)
      .leftJoin(transcripts, eq(transcripts.recordingId, assessments.recordingId))
      .where(eq(assessments.recordingId, recordingId));
    const judged = row?.result?.judged;
    const [previous, focusVotes] = await Promise.all([previousAttempt(recording), focusVotesOn(userId, recordingId)]);
    // Only a scored assessment is compared, so the cards' changes always sit beside the total's.
    const compared = judged && row.total !== null ? previous : null;
    return (
      <>
        <BarSignalCard signal={judged?.barSignal} rationale={judged?.barRationale} targetRole={targetRole} />
        <CoachInsightsCard insights={judged?.coachInsights} topic={topic} />
        {/* Assessments from before judging was added have no total or feedback. */}
        {judged && row.total !== null && (
          <ScoreComposition total={row.total} scores={scoredOf(row.scores)} previous={compared} />
        )}
        {/* Assessments from before measuring was added have no result. */}
        {row?.result && (
          <DimensionCards
            scores={row.scores}
            previousScores={compared?.scores}
            measured={row.result.measured}
            judged={judged}
            // The rates per minute were worked out from the transcript's length, so the duration shown beside them is too.
            durationSeconds={row.audioSeconds ?? durationSeconds}
          />
        )}
        {judged && (
          <OverallResult
            recordingId={recordingId}
            overview={judged.overview}
            strengths={judged.strengths}
            areasToImprove={judged.areasToImprove}
            focusVotes={focusVotes}
          />
        )}
        <FollowUpQuestionsCard recordingId={recordingId} questions={judged?.followUpQuestions} />
        <section className="card stack">
          <h2>Transcript</h2>
          <p>{row?.transcript ?? "This recording has no transcript."}</p>
        </section>
      </>
    );
  }

  const keysLink = (
    <p>
      <Link href="/account">Add your provider keys to get feedback</Link>
    </p>
  );
  const startButton = (label: string) => (
    <form action={assessRecording}>
      <input type="hidden" name="recordingId" value={recordingId} />
      <button>{label}</button>
    </form>
  );

  if (assessment.status === "failed") {
    return (
      <section className="card stack" aria-live="polite">
        <p className="error">{assessment.error}</p>
        {canAssess ? startButton("Retry") : keysLink}
      </section>
    );
  }

  return (
    <section className="card stack">
      <p className="muted">Not assessed</p>
      {canAssess ? startButton("Assess") : keysLink}
    </section>
  );
}

/** Judged assessments have every dimension's score. */
function scoredOf(scores: Record<DimensionKey, number | null>): Record<DimensionKey, number> {
  return Object.fromEntries(DIMENSION_KEYS.map((key) => [key, scores[key] ?? 0])) as Record<DimensionKey, number>;
}
