"use client";

import Link from "next/link";
import { useState } from "react";

import { MAX_TOTAL } from "@/lib/assessment/dimensions";
import { targetRoleLabel } from "@/lib/practice";
import type { RoleBrief } from "@/lib/roles/types";
import { STORY_READINESS_LABELS } from "@/lib/stories/constants";
import {
  addStoryForCompetencyHref,
  buildCompetencyCoverage,
  type CompetencyCoverageMatrix,
  type CoverageStory,
  practiseGapHref,
} from "@/lib/stories/coverage";

export type CoverageRole = {
  id: string;
  title: string;
  company: string | null;
  seniorityLevel: string;
  roleBrief: RoleBrief | null;
};

type CoverageMatrixProps = {
  stories: readonly CoverageStory[];
  targetRoles: readonly CoverageRole[];
  initialRoleId?: string | null;
  initialMatrix?: CompetencyCoverageMatrix;
};

export function CoverageMatrix({ stories, targetRoles, initialRoleId = null, initialMatrix }: CoverageMatrixProps) {
  const validInitial = initialRoleId && targetRoles.some((r) => r.id === initialRoleId) ? initialRoleId : "";
  const [selectedRoleId, setSelectedRoleId] = useState<string>(validInitial);

  const selectedRole = selectedRoleId ? (targetRoles.find((r) => r.id === selectedRoleId) ?? null) : null;
  const matrix =
    initialMatrix && selectedRoleId === validInitial
      ? initialMatrix
      : buildCompetencyCoverage(stories, selectedRole ? selectedRole.roleBrief : undefined);

  function handleRoleChange(nextRoleId: string) {
    setSelectedRoleId(nextRoleId);
    const url = new URL(window.location.href);
    if (nextRoleId) {
      url.searchParams.set("role", nextRoleId);
    } else {
      url.searchParams.delete("role");
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  return (
    <section className="stack coverage-section" aria-labelledby="coverage-matrix-heading">
      <div className="coverage-header">
        <div>
          <h2 id="coverage-matrix-heading">Competency Coverage Matrix</h2>
          <p className="muted">
            {selectedRole
              ? `Checking your stories against ${targetRoleLabel(selectedRole)} (${selectedRole.seniorityLevel}).`
              : "See how your stories cover the 10 core interview competencies, or filter by a Target Role."}
          </p>
        </div>

        <div className="coverage-filter">
          <label htmlFor="coverage-role-filter">Filter by Target Role</label>
          <select
            id="coverage-role-filter"
            value={selectedRoleId}
            onChange={(event) => handleRoleChange(event.target.value)}
          >
            <option value="">All core competencies</option>
            {targetRoles.map((role) => (
              <option key={role.id} value={role.id}>
                {targetRoleLabel(role)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {targetRoles.length === 0 && (
        <p className="muted">
          No Target Roles saved yet. <Link href="/roles">Add a Target Role</Link> to see role-specific competencies and
          bar notes.
        </p>
      )}

      {selectedRole && !matrix.hasRoleBrief ? (
        <div className="card stack">
          <p>
            <strong>{targetRoleLabel(selectedRole)}</strong> doesn&apos;t have a Role Brief yet. Add competencies and
            bar notes on the Roles page to see coverage for this role.
          </p>
          <div className="row">
            <Link href="/roles" className="button">
              Edit Target Roles
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="coverage-summary">
            <p className="coverage-summary-stat">
              <strong>
                {matrix.coveredCount} of {matrix.totalCount} competencies covered
              </strong>
              {matrix.gapCount > 0 ? (
                <span className="muted">
                  {" "}
                  · {matrix.gapCount} {matrix.gapCount === 1 ? "gap" : "gaps"} to fill
                </span>
              ) : (
                <span className="coverage-complete"> · All competencies covered</span>
              )}
            </p>
            {selectedRole?.roleBrief?.summary && <p className="muted">{selectedRole.roleBrief.summary}</p>}
          </div>

          <div className="coverage-grid">
            {matrix.rows.map((row) => {
              const headingId = `coverage-competency-${row.competency.id}`;
              return (
                <section
                  key={row.competency.id}
                  aria-labelledby={headingId}
                  data-gap={row.isGap ? "true" : undefined}
                  className={`card coverage-row${row.isGap ? " coverage-row-gap" : ""}`}
                >
                  <div className="coverage-row-head">
                    <h3 id={headingId}>{row.competency.label}</h3>
                    {row.isGap ? (
                      <span className="tag coverage-gap-badge">Gap · 0 stories</span>
                    ) : (
                      <span className="tag coverage-covered-badge">
                        {row.stories.length} {row.stories.length === 1 ? "story" : "stories"}
                      </span>
                    )}
                  </div>

                  {row.barNote ? (
                    <p className="coverage-bar-note">{row.barNote}</p>
                  ) : (
                    <p className="muted coverage-description">{row.competency.description}</p>
                  )}

                  {row.isGap ? (
                    <div className="coverage-gap-actions">
                      <Link href={addStoryForCompetencyHref(row.competency.id)} className="button primary">
                        Add a story
                      </Link>
                      <Link href={practiseGapHref(selectedRole?.id)} className="button">
                        Practise a question
                      </Link>
                    </div>
                  ) : (
                    <ul className="coverage-story-list">
                      {row.stories.map((story) => (
                        <li key={story.id}>
                          <Link href={`/stories/${story.id}`} className="coverage-story-link">
                            <span>{story.title}</span>
                            <span className="coverage-story-meta">
                              {story.takeCount !== undefined && story.takeCount > 0 && (
                                <span className="muted">
                                  {`${story.takeCount} ${story.takeCount === 1 ? "take" : "takes"}${
                                    story.bestScore != null ? ` · Best ${story.bestScore}/${MAX_TOTAL}` : ""
                                  }`}
                                </span>
                              )}
                              <span className={`tag story-readiness story-readiness-${story.readiness}`}>
                                {STORY_READINESS_LABELS[story.readiness]}
                              </span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
