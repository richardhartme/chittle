import { BAR_SIGNALS, type BarSignal } from "@/lib/assessment/bar-signal";

type Props = {
  signal?: BarSignal;
  rationale?: string;
  /** Formatted Target Role label when calibrated to a Target Role, or null/undefined for general interview bar. */
  targetRole?: string | null;
};

/**
 * Prominent calibrated Interviewer Bar Signal card on the results page (SPEC → Assessment → Interviewer Bar Signal).
 * Hidden for older assessments produced before scoring version 5.
 */
export function BarSignalCard({ signal, rationale, targetRole }: Props) {
  if (!signal) return null;
  const { label } = BAR_SIGNALS[signal];
  return (
    <section className={`card stack bar-signal-card ${signal}`} aria-labelledby="bar-signal-heading">
      <div className="bar-signal-header">
        <div className="bar-signal-title">
          <h2 id="bar-signal-heading" className="bar-signal-heading">
            Interviewer bar signal
          </h2>
          <p className="muted bar-signal-context">
            {targetRole ? `Calibrated to ${targetRole}` : "General interview bar"}
          </p>
        </div>
        <span className={`bar-signal-badge ${signal}`}>{label}</span>
      </div>
      {rationale && <p>{rationale}</p>}
    </section>
  );
}
