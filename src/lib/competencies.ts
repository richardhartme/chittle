import { z } from "zod";

/**
 * The shared 10-competency core taxonomy referenced by both Target Role Briefs and STAR Stories
 * so competency coverage matching is deterministic and requires no LLM calls.
 */
export const COMPETENCY_IDS = [
  "ownership",
  "conflict",
  "failure",
  "leadership",
  "ambiguity",
  "technical_depth",
  "execution",
  "collaboration",
  "impact",
  "growth",
] as const;

export type CompetencyId = (typeof COMPETENCY_IDS)[number];

export type Competency = {
  id: CompetencyId;
  label: string;
  description: string;
};

export const COMPETENCIES: readonly Competency[] = [
  {
    id: "ownership",
    label: "Ownership & Accountability",
    description: "Stepping up beyond your remit, taking responsibility for outcomes and following through.",
  },
  {
    id: "conflict",
    label: "Conflict & Disagreement",
    description:
      "Navigating differing views constructively, challenging decisions respectfully and reaching alignment.",
  },
  {
    id: "failure",
    label: "Failure & Learning",
    description: "Owning mistakes openly, diagnosing root causes and changing how you work afterwards.",
  },
  {
    id: "leadership",
    label: "Leadership & Influence",
    description: "Setting direction, rallying people without relying on title and raising the bar for a group.",
  },
  {
    id: "ambiguity",
    label: "Ambiguity & Trade-offs",
    description: "Making sound calls with incomplete information and weighing competing constraints clearly.",
  },
  {
    id: "technical_depth",
    label: "Technical / Domain Depth",
    description: "Applying deep craft or domain judgement to solve hard, non-trivial problems.",
  },
  {
    id: "execution",
    label: "Execution under Pressure",
    description: "Delivering reliably under tight deadlines, shifting scope or high-stakes incidents.",
  },
  {
    id: "collaboration",
    label: "Cross-team Collaboration",
    description: "Working across functions or teams to unblock dependencies and ship shared goals.",
  },
  {
    id: "impact",
    label: "User & Business Impact",
    description: "Focusing effort on measurable outcomes that matter to customers and the business.",
  },
  {
    id: "growth",
    label: "Growth, Feedback & Mentoring",
    description: "Developing others, giving and receiving candid feedback and investing in team capability.",
  },
] as const;

export const COMPETENCY_BY_ID: Record<CompetencyId, Competency> = Object.fromEntries(
  COMPETENCIES.map((c) => [c.id, c]),
) as Record<CompetencyId, Competency>;

export const competencyIdSchema = z.enum(COMPETENCY_IDS);

export function isCompetencyId(value: string): value is CompetencyId {
  return Object.hasOwn(COMPETENCY_BY_ID, value);
}
