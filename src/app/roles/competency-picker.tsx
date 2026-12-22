"use client";

import { COMPETENCIES, type CompetencyId } from "@/lib/competencies";

type Props = {
  selectedIds: ReadonlySet<CompetencyId>;
  atLimit: boolean;
  onAdd: (id: CompetencyId) => void;
  onRemove: (id: CompetencyId) => void;
};

/** Toggle chip bar for selecting priority competencies from the shared taxonomy. */
export function CompetencyPicker({ selectedIds, atLimit, onAdd, onRemove }: Props) {
  return (
    <div className="competency-picker">
      {COMPETENCIES.map((comp) => {
        const selected = selectedIds.has(comp.id);
        return (
          <button
            key={comp.id}
            type="button"
            className={selected ? "tag competency-chip selected" : "tag competency-chip"}
            disabled={!selected && atLimit}
            aria-pressed={selected}
            aria-label={selected ? `Remove ${comp.label}` : `Add ${comp.label}`}
            onClick={() => (selected ? onRemove(comp.id) : onAdd(comp.id))}
          >
            {selected ? "✓ " : "+ "}
            {comp.label}
          </button>
        );
      })}
    </div>
  );
}
