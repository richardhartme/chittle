"use client";

import { COMPETENCY_BY_ID, type CompetencyId, isCompetencyId } from "@/lib/competencies";
import { BAR_NOTE_MAX_LENGTH, type RoleBriefCompetency } from "@/lib/roles/types";

type Props = {
  competencies: readonly RoleBriefCompetency[];
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (id: CompetencyId) => void;
  onUpdateBarNote: (id: CompetencyId, barNote: string) => void;
};

/** Reorderable list of selected Role Brief competencies with their role-specific bar note inputs. */
export function BriefCompetencyList({ competencies, onMove, onRemove, onUpdateBarNote }: Props) {
  if (competencies.length === 0) return null;

  return (
    <ol className="brief-edit-list">
      {competencies.map((item, index) => {
        const label = isCompetencyId(item.competencyId) ? COMPETENCY_BY_ID[item.competencyId].label : item.competencyId;
        return (
          <li key={item.competencyId} className="brief-edit-item stack">
            <div className="row brief-edit-item-head">
              <strong>{label}</strong>
              <div className="row">
                <button
                  type="button"
                  className="link-button"
                  disabled={index === 0}
                  aria-label={`Move ${label} up`}
                  onClick={() => onMove(index, -1)}
                >
                  Up
                </button>
                <button
                  type="button"
                  className="link-button"
                  disabled={index === competencies.length - 1}
                  aria-label={`Move ${label} down`}
                  onClick={() => onMove(index, 1)}
                >
                  Down
                </button>
                <button
                  type="button"
                  className="link-button"
                  aria-label={`Remove ${label} from brief`}
                  onClick={() => onRemove(item.competencyId)}
                >
                  Remove
                </button>
              </div>
            </div>
            <label>
              <span className="sr-only">Bar note for {label}</span>
              <input
                value={item.barNote}
                onChange={(event) => onUpdateBarNote(item.competencyId, event.target.value)}
                maxLength={BAR_NOTE_MAX_LENGTH}
                placeholder={`What does "meets the bar" look like for ${label}?`}
                required
              />
            </label>
          </li>
        );
      })}
    </ol>
  );
}
