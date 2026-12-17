/**
 * The calibrated Interviewer Bar Signal levels (SPEC → Assessment → Interviewer Bar Signal).
 * Kept free of server imports so client components can import it directly.
 */
export const BAR_SIGNAL_IDS = ["exceeds_bar", "meets_bar", "below_bar"] as const;

export type BarSignal = (typeof BAR_SIGNAL_IDS)[number];

export const BAR_SIGNALS: Record<BarSignal, { label: string }> = {
  exceeds_bar: { label: "Exceeds bar" },
  meets_bar: { label: "Meets bar" },
  below_bar: { label: "Below bar" },
};
