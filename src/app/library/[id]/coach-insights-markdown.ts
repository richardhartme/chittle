import type { CoachInsights } from "@/lib/assessment/score";

/** The coach insights as a Markdown document, in the drawer's order, headed by the recording's topic. Pure. */
export function coachInsightsMarkdown(insights: CoachInsights, topic: string): string {
  const { summary, howYouSaidIt, betterOrder, orderExplanation, tryOpeningWith, shorterWays, idealVersion } = insights;
  const numbered = (points: string[]) => points.map((point, i) => `${i + 1}. ${point}`).join("\n");

  const blocks = [
    `# Coach insights: ${topic}`,
    summary,
    "## Your order",
    numbered(howYouSaidIt),
    "## Better order",
    numbered(betterOrder),
    orderExplanation,
    "## Try opening with",
    `> “${tryOpeningWith}”`,
    ...(shorterWays.length > 0
      ? [
          "## Shorter ways to say it",
          shorterWays
            .map(
              ({ original, shorter, savedWords }) =>
                `- ~~${original}~~ → ${shorter} _(saved ${savedWords} ${savedWords === 1 ? "word" : "words"})_`,
            )
            .join("\n"),
        ]
      : []),
    "## Ideal version",
    ...idealVersion.flatMap(({ step, text }) => [`### ${step}`, text]),
  ];
  return `${blocks.filter(Boolean).join("\n\n")}\n`;
}

/** A file name for the topic's coach insights, such as `tell-me-about-a-project-coach-insights.md`. Pure. */
export function coachInsightsFileName(topic: string): string {
  const slug = topic
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  return `${slug ? `${slug}-` : ""}coach-insights.md`;
}
