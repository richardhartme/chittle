import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { assessRecording, deleteRecording } from "@/app/library/actions";
import { ConfirmDeleteForm } from "@/components/confirm-delete-form";
import { SubmitButton } from "@/components/submit-button";
import { db } from "@/db";
import {
  assessments,
  type FocusVote,
  type LlmProvider,
  type Recording,
  recordings,
  stories,
  targetRoles,
  topics,
  transcripts,
} from "@/db/schema";
import { DIMENSION_KEYS, type DimensionKey, scoredOf } from "@/lib/assessment/dimensions";
import { previousAttempt } from "@/lib/assessment/previous-attempt";
import type { AssessmentResult } from "@/lib/assessment/result";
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
import { getActiveLlmProvider, hasProviderKeys, providerDetails } from "@/lib/provider-keys";

import { AssessmentPoller } from "./assessment-poller";
import { AudioPlayer } from "./audio-player";
import { BarSignalCard } from "./bar-signal";
import { CoachInsightsCard } from "./coach-insights";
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

type DoneDetails = {
  transcript: string | null;
  audioSeconds: number | null;
  total: number | null;
  scores: Record<DimensionKey, number | null>;
  result: AssessmentResult | null;
  focusVotes: Record<string, FocusVote>;
  llmProvider: LlmProvider | null;
  llmModel: string | null;
};

async function Recording({ params }: Pick<PageProps<"/library/[id]">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const [[row], canAssess, activeLlmProvider, focusVotes] = await Promise.all([
    db
      .select({
        recording: recordings,
        topic: topics.text,
        story: { id: stories.id, title: stories.title },
        targetRoleTitle: targetRoles.title,
        targetRoleCompany: targetRoles.company,
        assessment: assessmentStateColumns,
        scoringVersion: assessments.scoringVersion,
        llmProvider: assessments.llmProvider,
        llmModel: assessments.llmModel,
        total: assessments.totalScore,
        scores: dimensionScoreColumns,
        result: assessments.result,
        transcript: transcripts.text,
        audioSeconds: transcripts.audioSeconds,
      })
      .from(recordings)
      .innerJoin(topics, eq(topics.id, recordings.topicId))
      .leftJoin(stories, and(eq(stories.id, recordings.storyId), eq(stories.userId, user.id)))
      .leftJoin(targetRoles, and(eq(targetRoles.id, recordings.targetRoleId), eq(targetRoles.userId, user.id)))
      .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
      .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
      .where(and(eq(recordings.id, id), eq(recordings.userId, user.id))),
    hasProviderKeys(user.id),
    getActiveLlmProvider(user.id),
    focusVotesOn(user.id, id),
  ]);
  if (!row) notFound();

  const { recording, topic, story } = row;
  const assessment = toAssessmentState(row.assessment);
  const mode = recordingMode(recording.mimeType);
  const src = `/api/recordings/${recording.id}/file`;
  const targetRole = row.targetRoleTitle
    ? targetRoleLabel({ title: row.targetRoleTitle, company: row.targetRoleCompany })
    : null;
  const activeProviderLabel = activeLlmProvider ? providerDetails[activeLlmProvider].label : null;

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
        details={{
          transcript: row.transcript,
          audioSeconds: row.audioSeconds,
          total: row.total,
          scores: Object.fromEntries(DIMENSION_KEYS.map((key) => [key, row.scores?.[key] ?? null])) as Record<
            DimensionKey,
            number | null
          >,
          result: row.result,
          focusVotes,
          llmProvider: row.llmProvider,
          llmModel: row.llmModel,
        }}
      />

      {assessment.status === "done" && (
        <ReassessPanel
          recordingId={recording.id}
          scoringVersion={row.scoringVersion}
          canReassess={canAssess}
          providerLabel={activeProviderLabel}
        />
      )}
      <ConfirmDeleteForm
        action={deleteRecording}
        fieldName="recordingId"
        fieldValue={recording.id}
        confirmMessage="Delete this recording? You can't undo this."
        label="Delete recording"
        sectionLabel="Delete recording"
      />
    </div>
  );
}

async function AssessmentPanel({
  recording,
  topic,
  targetRole,
  assessment,
  canAssess,
  details,
}: {
  recording: Recording;
  topic: string;
  targetRole: string | null;
  assessment: AssessmentState;
  canAssess: boolean;
  details: DoneDetails;
}) {
  const { id: recordingId, durationSeconds } = recording;
  if (assessment.status === "pending") {
    return (
      <section className="card" aria-live="polite">
        <p>Analysing…</p>
        <AssessmentPoller recordingId={recordingId} status="pending" />
      </section>
    );
  }

  if (assessment.status === "done") {
    const judged = details.result?.judged;
    // Only a scored assessment is compared, so the cards' changes always sit beside the total's.
    const compared = judged && details.total !== null ? await previousAttempt(recording) : null;
    return (
      <>
        <BarSignalCard signal={judged?.barSignal} rationale={judged?.barRationale} targetRole={targetRole} />
        <CoachInsightsCard insights={judged?.coachInsights} topic={topic} />
        {/* Assessments from before judging was added have no total or feedback. */}
        {judged && details.total !== null && (
          <ScoreComposition total={details.total} scores={scoredOf(details.scores)} previous={compared} />
        )}
        {/* Assessments from before measuring was added have no result. */}
        {details.result && (
          <DimensionCards
            scores={details.scores}
            previousScores={compared?.scores}
            measured={details.result.measured}
            judged={judged}
            // The rates per minute were worked out from the transcript's length, so the duration shown beside them is too.
            durationSeconds={details.audioSeconds ?? durationSeconds}
          />
        )}
        {judged && (
          <OverallResult
            recordingId={recordingId}
            overview={judged.overview}
            strengths={judged.strengths}
            areasToImprove={judged.areasToImprove}
            focusVotes={details.focusVotes}
          />
        )}
        <FollowUpQuestionsCard recordingId={recordingId} questions={judged?.followUpQuestions} />
        <section className="card stack">
          <h2>Transcript</h2>
          <p>{details.transcript ?? "This recording has no transcript."}</p>
        </section>
        {details.llmProvider && (
          <p className="muted">
            Assessed with {providerDetails[details.llmProvider].label}
            {details.llmModel ? ` · ${details.llmModel}` : ""}
          </p>
        )}
      </>
    );
  }

  const keysLink = (
    <p>
      <Link href="/account">Add your provider keys to get feedback</Link>
    </p>
  );
  const startButton = (label: string, pendingLabel: string) => (
    <form action={assessRecording}>
      <input type="hidden" name="recordingId" value={recordingId} />
      <SubmitButton label={label} pendingLabel={pendingLabel} />
    </form>
  );

  if (assessment.status === "failed") {
    return (
      <section className="card stack" aria-live="polite">
        <p className="error">{assessment.error}</p>
        {canAssess ? startButton("Retry", "Retrying…") : keysLink}
      </section>
    );
  }

  return (
    <section className="card stack">
      <p className="muted">Not assessed</p>
      {canAssess ? startButton("Assess", "Starting…") : keysLink}
    </section>
  );
}
