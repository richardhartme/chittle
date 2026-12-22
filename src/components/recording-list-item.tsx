import Link from "next/link";

import type { AssessmentState } from "@/lib/assessment/status";
import { formatAssessmentStatus, formatDate, formatDuration } from "@/lib/format";

type Props = {
  href: string;
  title: string;
  tags: readonly string[];
  createdAt: Date;
  durationSeconds: number;
  assessmentStatus: AssessmentState["status"];
  totalScore: number | null;
};

/** One recording entry in a list (Library or Story take history), with unified Assessment status formatting. */
export function RecordingListItem({
  href,
  title,
  tags,
  createdAt,
  durationSeconds,
  assessmentStatus,
  totalScore,
}: Props) {
  const statusLabel = formatAssessmentStatus(assessmentStatus, totalScore);
  return (
    <li className="card">
      <Link href={href}>
        <strong>{title}</strong>
        <div className="muted">
          {tags.map((tag, index) => (
            <span key={`${tag}-${index}`} className="tag">
              {tag}
            </span>
          ))}
          {formatDate(createdAt)} · {formatDuration(durationSeconds)}
          {statusLabel ? ` · ${statusLabel}` : null}
        </div>
      </Link>
    </li>
  );
}
