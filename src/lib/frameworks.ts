/** The interview answer structures a question type can be judged against (see SPEC → Question types). */
export const FRAMEWORK_IDS = ["star", "present_past_future", "prep", "context_tradeoffs_outcome"] as const;
export type FrameworkId = (typeof FRAMEWORK_IDS)[number];

export type FrameworkStep = { label: string; description: string };
export type Framework = { name: string; steps: FrameworkStep[] };

/** Each interview framework's name and its steps, in the order an answer should take them. */
export const FRAMEWORKS: Record<FrameworkId, Framework> = {
  star: {
    name: "STAR",
    steps: [
      { label: "Situation", description: "Set the scene: where and when it happened, and who was involved." },
      { label: "Task", description: "What you were responsible for, or the challenge you faced." },
      { label: "Action", description: "The specific steps you took yourself." },
      { label: "Result", description: "What happened in the end, ideally measured, and what you learned." },
    ],
  },
  present_past_future: {
    name: "Present / Past / Future",
    steps: [
      { label: "Present", description: "What you do now, your current scope and the work you are known for." },
      { label: "Past", description: "The key experiences and achievements that built up to where you are." },
      { label: "Future / Why this role", description: "What you are looking for next and why this role and team fit." },
    ],
  },
  prep: {
    name: "PREP",
    steps: [
      { label: "Point", description: "State your main point or recommendation up front." },
      { label: "Reason", description: "Give the core reasoning or criteria behind it." },
      { label: "Example", description: "Back it up with a concrete example, trade-off or scenario." },
      { label: "Point restated", description: "Finish by restating your point, sharpened by what you've said." },
    ],
  },
  context_tradeoffs_outcome: {
    name: "Context / Trade-offs / Execution / Outcome",
    steps: [
      { label: "Context", description: "The problem, constraints and stakes of the project or system." },
      { label: "Trade-offs", description: "The key options you weighed and why you chose your approach." },
      { label: "Execution", description: "How you drove the work through architecture, implementation or delivery." },
      { label: "Outcome", description: "The measurable impact, what held up in production and what you would change." },
    ],
  },
};
