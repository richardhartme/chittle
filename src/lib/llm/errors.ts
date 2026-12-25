import type { LlmProvider } from "@/db/schema";
import { providerDetails } from "@/lib/provider-keys/metadata";

/** Raised when an AI provider rejects the supplied API key (HTTP 401). Never carries the raw key. */
export class LlmAuthError extends Error {
  readonly provider: LlmProvider;

  constructor(provider: LlmProvider, message = `${providerDetails[provider].label} rejected the key.`) {
    super(message);
    this.name = "LlmAuthError";
    this.provider = provider;
  }
}

/** Raised when an AI provider declines a request (Anthropic refusal or OpenAI refusal output item). */
export class LlmRefusalError extends Error {
  readonly provider: LlmProvider;

  constructor(provider: LlmProvider, message = `${providerDetails[provider].label} declined the request.`) {
    super(message);
    this.name = "LlmRefusalError";
    this.provider = provider;
  }
}
