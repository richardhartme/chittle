import { llmProvider, provider, type LlmProvider, type Provider } from "@/db/schema";

export const providers = provider.enumValues;
export const llmProviders = llmProvider.enumValues;

export function isLlmProvider(value: string): value is LlmProvider {
  return (llmProviders as readonly string[]).includes(value);
}

/** How each provider is shown to the speaker, and where they create a key. */
export const providerDetails: Record<Provider, { label: string; keysUrl: string }> = {
  deepgram: { label: "Deepgram", keysUrl: "https://console.deepgram.com/" },
  anthropic: { label: "Anthropic", keysUrl: "https://platform.claude.com/settings/keys" },
  openai: { label: "OpenAI", keysUrl: "https://platform.openai.com/api-keys" },
};
