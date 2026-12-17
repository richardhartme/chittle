"use client";

import { type FormEvent, useActionState, useState } from "react";

import type { TargetRole } from "@/db/schema";
import { COMPETENCY_BY_ID } from "@/lib/competencies";
import {
  COMPANY_MAX_LENGTH,
  JOB_DESCRIPTION_MAX_LENGTH,
  SENIORITY_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from "@/lib/roles/types";

import {
  deleteTargetRoleAction,
  reextractRoleBriefAction,
  type TargetRoleActionState,
  updateTargetRoleAction,
} from "./actions";
import { RoleBriefEditor } from "./role-brief-editor";

type Props = {
  role: TargetRole;
  hasAnthropicKey: boolean;
};

type Mode = "view" | "edit-details" | "edit-brief";

export function TargetRoleCard({ role, hasAnthropicKey }: Props) {
  const [mode, setMode] = useState<Mode>("view");
  const [title, setTitle] = useState(role.title);
  const [company, setCompany] = useState(role.company ?? "");
  const [seniorityLevel, setSeniorityLevel] = useState(role.seniorityLevel);
  const [jobDescription, setJobDescription] = useState(role.jobDescription);

  const [detailsState, detailsAction, detailsPending] = useActionState(
    async (prev: TargetRoleActionState, formData: FormData) => {
      const result = await updateTargetRoleAction(prev, formData);
      if (result?.saved) setMode("view");
      return result;
    },
    undefined,
  );
  const [reextractState, reextractAction, reextractPending] = useActionState(reextractRoleBriefAction, undefined);
  const [, deleteAction, deletePending] = useActionState(async (_prev: undefined, formData: FormData) => {
    await deleteTargetRoleAction(formData);
    return undefined;
  }, undefined);

  function enterEditDetails() {
    setTitle(role.title);
    setCompany(role.company ?? "");
    setSeniorityLevel(role.seniorityLevel);
    setJobDescription(role.jobDescription);
    setMode("edit-details");
  }

  function handleDeleteSubmit(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Delete this Target Role? Your recordings will be kept.")) {
      event.preventDefault();
    }
  }

  const brief = role.roleBrief;

  return (
    <article className="card stack">
      <div className="role-card-header">
        <div>
          <h3>{role.title}</h3>
          <div className="row">
            {role.company && <span className="muted">{role.company}</span>}
            <span className="tag">{brief?.seniorityLevel ?? role.seniorityLevel}</span>
          </div>
        </div>
        {mode === "view" && (
          <div className="row">
            <button type="button" onClick={enterEditDetails}>
              Edit details
            </button>
            <form action={deleteAction} onSubmit={handleDeleteSubmit}>
              <input type="hidden" name="roleId" value={role.id} />
              <button className="danger" disabled={deletePending}>
                {deletePending ? "Deleting…" : "Delete"}
              </button>
            </form>
          </div>
        )}
      </div>

      {mode === "edit-details" && (
        <form action={detailsAction} className="stack">
          <input type="hidden" name="roleId" value={role.id} />
          <div className="role-form-grid">
            <label>
              Job title
              <input
                name="title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={TITLE_MAX_LENGTH}
                required
              />
            </label>
            <label>
              Company (optional)
              <input
                name="company"
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                maxLength={COMPANY_MAX_LENGTH}
              />
            </label>
            <label>
              Seniority level
              <input
                name="seniorityLevel"
                list="seniority-suggestions"
                value={seniorityLevel}
                onChange={(event) => setSeniorityLevel(event.target.value)}
                maxLength={SENIORITY_MAX_LENGTH}
                required
              />
            </label>
          </div>
          <label>
            Job description
            <textarea
              name="jobDescription"
              rows={6}
              value={jobDescription}
              onChange={(event) => setJobDescription(event.target.value)}
              maxLength={JOB_DESCRIPTION_MAX_LENGTH}
              required
            />
          </label>
          {detailsState?.error && <p className="error">{detailsState.error}</p>}
          <div className="row">
            <button className="primary" disabled={detailsPending}>
              {detailsPending ? "Saving…" : "Save changes"}
            </button>
            {hasAnthropicKey && (
              <button name="reextract" value="1" disabled={detailsPending}>
                {detailsPending ? "Extracting…" : "Save & re-extract Role Brief"}
              </button>
            )}
            <button type="button" className="link-button" onClick={() => setMode("view")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === "edit-brief" && (
        <RoleBriefEditor
          roleId={role.id}
          roleDetails={{
            title: role.title,
            company: role.company,
            seniorityLevel: role.seniorityLevel,
            jobDescription: role.jobDescription,
          }}
          initialBrief={brief}
          onDone={() => setMode("view")}
        />
      )}

      {mode === "view" && (
        <div className="stack">
          {detailsState?.extractionError && <p className="error">{detailsState.extractionError}</p>}
          {reextractState?.error && <p className="error">{reextractState.error}</p>}
          {reextractState?.extractionError && <p className="error">{reextractState.extractionError}</p>}

          {brief ? (
            <div className="role-brief stack">
              {brief.summary && <p>{brief.summary}</p>}
              <ol className="role-brief-list">
                {brief.competencies.map((item) => {
                  const meta = COMPETENCY_BY_ID[item.competencyId];
                  return (
                    <li key={item.competencyId} className="role-brief-item">
                      <strong>{meta.label}</strong>
                      <p className="muted">{item.barNote}</p>
                    </li>
                  );
                })}
              </ol>
              <div className="row">
                <button type="button" onClick={() => setMode("edit-brief")}>
                  Edit Role Brief
                </button>
                {hasAnthropicKey && (
                  <form action={reextractAction}>
                    <input type="hidden" name="roleId" value={role.id} />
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
                No Role Brief yet. Fill it in manually so your practice sessions and Story Bank coverage match this
                role.
              </p>
              <div className="row">
                <button type="button" className="primary" onClick={() => setMode("edit-brief")}>
                  Fill in Role Brief manually
                </button>
                {hasAnthropicKey && (
                  <form action={reextractAction}>
                    <input type="hidden" name="roleId" value={role.id} />
                    <button disabled={reextractPending}>
                      {reextractPending ? "Extracting…" : "Extract Role Brief"}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          <details className="role-jd-details">
            <summary className="muted">View job description</summary>
            <pre className="role-jd-text">{role.jobDescription}</pre>
          </details>
        </div>
      )}
    </article>
  );
}
