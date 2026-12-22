"use client";

import { COMPETENCY_BY_ID, isCompetencyId } from "@/lib/competencies";
import type { RoleBrief } from "@/lib/roles/types";

type Props = {
  roleId: string;
  jobDescription: string;
  brief: RoleBrief | null;
  hasAnthropicKey: boolean;
  notice: string | null;
  reextractAction: (formData: FormData) => void;
  reextractPending: boolean;
  onEditBrief: () => void;
};

/** Read-only view of a Target Role's Role Brief (or empty prompt) plus collapsible job description. */
export function RoleBriefView({
  roleId,
  jobDescription,
  brief,
  hasAnthropicKey,
  notice,
  reextractAction,
  reextractPending,
  onEditBrief,
}: Props) {
  return (
    <div className="stack">
      {notice && <p className="error">{notice}</p>}

      {brief ? (
        <div className="role-brief stack">
          {brief.summary && <p>{brief.summary}</p>}
          <ol className="role-brief-list">
            {brief.competencies.map((item) => {
              const label = isCompetencyId(item.competencyId)
                ? COMPETENCY_BY_ID[item.competencyId].label
                : item.competencyId;
              return (
                <li key={item.competencyId} className="role-brief-item">
                  <strong>{label}</strong>
                  <p className="muted">{item.barNote}</p>
                </li>
              );
            })}
          </ol>
          <div className="row">
            <button type="button" onClick={onEditBrief}>
              Edit Role Brief
            </button>
            {hasAnthropicKey && (
              <form action={reextractAction}>
                <input type="hidden" name="roleId" value={roleId} />
                <button disabled={reextractPending}>
                  {reextractPending ? "Extracting…" : "Re-extract Role Brief"}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        <div className="stack">
          <p className="muted">
            No Role Brief yet. Fill it in manually so your practice sessions and Story Bank coverage match this role.
          </p>
          <div className="row">
            <button type="button" className="primary" onClick={onEditBrief}>
              Fill in Role Brief manually
            </button>
            {hasAnthropicKey && (
              <form action={reextractAction}>
                <input type="hidden" name="roleId" value={roleId} />
                <button disabled={reextractPending}>{reextractPending ? "Extracting…" : "Extract Role Brief"}</button>
              </form>
            )}
          </div>
        </div>
      )}

      <details className="role-jd-details">
        <summary className="muted">View job description</summary>
        <pre className="role-jd-text">{jobDescription}</pre>
      </details>
    </div>
  );
}
