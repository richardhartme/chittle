import { and, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";

import { db } from "@/db";
import { assessments, recordings, targetRoles, topics } from "@/db/schema";
import { MAX_TOTAL } from "@/lib/assessment/dimensions";
import { assessmentStateColumns, toAssessmentState, type AssessmentState } from "@/lib/assessment/status";
import { requireUser } from "@/lib/auth/session";
import { formatDate, formatDuration } from "@/lib/format";
import { recordingMode, targetRoleLabel } from "@/lib/practice";
import { listTargetRoles } from "@/lib/roles";

export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <Suspense fallback={null}>
      <Library searchParams={searchParams} />
    </Suspense>
  );
}

type RoleFilter = { kind: "all" } | { kind: "general" } | { kind: "role"; roleId: string };

function parseRoleFilter(raw: string | string[] | undefined, ownedRoleIds: Set<string>): RoleFilter {
  if (raw === "general") return { kind: "general" };
  if (typeof raw === "string" && ownedRoleIds.has(raw)) return { kind: "role", roleId: raw };
  return { kind: "all" };
}

async function Library({ searchParams }: Pick<PageProps<"/library">, "searchParams">) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const roles = await listTargetRoles(user.id);
  const filter = parseRoleFilter(query.role, new Set(roles.map((r) => r.id)));

  const roleCondition =
    filter.kind === "role"
      ? eq(recordings.targetRoleId, filter.roleId)
      : filter.kind === "general"
        ? isNull(recordings.targetRoleId)
        : undefined;

  const rows = await db
    .select({
      id: recordings.id,
      createdAt: recordings.createdAt,
      durationSeconds: recordings.durationSeconds,
      mimeType: recordings.mimeType,
      topic: topics.text,
      targetRoleTitle: targetRoles.title,
      targetRoleCompany: targetRoles.company,
      assessment: assessmentStateColumns,
      totalScore: assessments.totalScore,
    })
    .from(recordings)
    .innerJoin(topics, eq(topics.id, recordings.topicId))
    .leftJoin(targetRoles, and(eq(targetRoles.id, recordings.targetRoleId), eq(targetRoles.userId, user.id)))
    .leftJoin(assessments, eq(assessments.recordingId, recordings.id))
    .where(roleCondition ? and(eq(recordings.userId, user.id), roleCondition) : eq(recordings.userId, user.id))
    .orderBy(desc(recordings.createdAt));

  return (
    <>
      <h1>Your recordings</h1>
      {roles.length > 0 && (
        <div className="dashboard-filters">
          <div className="filter-group" role="group" aria-label="Target Role">
            <Link href="/library" className="filter-chip" aria-current={filter.kind === "all" ? "true" : undefined}>
              All roles
            </Link>
            <Link
              href="/library?role=general"
              className="filter-chip"
              aria-current={filter.kind === "general" ? "true" : undefined}
            >
              General interview
            </Link>
            {roles.map((role) => (
              <Link
                key={role.id}
                href={`/library?role=${role.id}`}
                className="filter-chip"
                aria-current={filter.kind === "role" && filter.roleId === role.id ? "true" : undefined}
              >
                {targetRoleLabel(role)}
              </Link>
            ))}
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        filter.kind === "role" ? (
          <p className="muted">
            No recordings for this Target Role yet.{" "}
            <Link href={`/practice?role=${filter.roleId}`}>Practise for this role</Link> or{" "}
            <Link href="/library">view all recordings</Link>.
          </p>
        ) : filter.kind === "general" ? (
          <p className="muted">
            No general interview recordings yet. <Link href="/practice">Start practising</Link> or{" "}
            <Link href="/library">view all recordings</Link>.
          </p>
        ) : (
          <p className="muted">
            No interview recordings yet. <Link href="/practice">Practise your first question.</Link>
          </p>
        )
      ) : (
        <ul className="recording-list">
          {rows.map((row) => (
            <li key={row.id} className="card">
              <Link href={`/library/${row.id}`}>
                <strong>{row.topic}</strong>
                <div className="muted">
                  <span className="tag">{recordingMode(row.mimeType) === "audio" ? "Audio" : "Video"}</span>
                  {row.targetRoleTitle && (
                    <span className="tag">
                      {targetRoleLabel({ title: row.targetRoleTitle, company: row.targetRoleCompany })}
                    </span>
                  )}
                  {formatDate(row.createdAt)} · {formatDuration(row.durationSeconds)}
                  {assessmentLabel(toAssessmentState(row.assessment).status, row.totalScore)}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function assessmentLabel(status: AssessmentState["status"], totalScore: number | null) {
  if (status === "pending") return " · Analysing…";
  if (status === "none") return " · Not assessed";
  // Assessments from before judging was added are done without a total.
  if (status === "done" && totalScore !== null) return ` · ${totalScore}/${MAX_TOTAL}`;
  return null;
}
