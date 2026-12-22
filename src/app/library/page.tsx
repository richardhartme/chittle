import { and, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";

import { FilterChipGroup } from "@/components/filter-chip-group";
import { RecordingListItem } from "@/components/recording-list-item";
import { db } from "@/db";
import { assessments, recordings, targetRoles, topics } from "@/db/schema";
import { assessmentStateColumns, toAssessmentState } from "@/lib/assessment/status";
import { requireUser } from "@/lib/auth/session";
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
          <FilterChipGroup
            label="Target Role"
            options={[
              { key: "all", label: "All roles", href: "/library", current: filter.kind === "all" },
              {
                key: "general",
                label: "General interview",
                href: "/library?role=general",
                current: filter.kind === "general",
              },
              ...roles.map((role) => ({
                key: role.id,
                label: targetRoleLabel(role),
                href: `/library?role=${role.id}`,
                current: filter.kind === "role" && filter.roleId === role.id,
              })),
            ]}
          />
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
          {rows.map((row) => {
            const tags = [
              recordingMode(row.mimeType) === "audio" ? "Audio" : "Video",
              ...(row.targetRoleTitle
                ? [targetRoleLabel({ title: row.targetRoleTitle, company: row.targetRoleCompany })]
                : []),
            ];
            return (
              <RecordingListItem
                key={row.id}
                href={`/library/${row.id}`}
                title={row.topic}
                tags={tags}
                createdAt={row.createdAt}
                durationSeconds={row.durationSeconds}
                assessmentStatus={toAssessmentState(row.assessment).status}
                totalScore={row.totalScore}
              />
            );
          })}
        </ul>
      )}
    </>
  );
}
