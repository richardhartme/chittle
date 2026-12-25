import type { LlmProvider } from "@/db/schema";

export type LlmCredentials = {
  provider: LlmProvider;
  key: string;
};

export type LlmEffort = "low" | "medium" | "high";
