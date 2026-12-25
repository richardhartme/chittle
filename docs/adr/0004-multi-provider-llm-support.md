# Multi-provider speaker-supplied AI support (Anthropic and OpenAI)

Speakers bring their own API keys for every speaker-keyed AI feature in Chittle — Assessment (judging and coach insights), Progress insight, Role Brief extraction, and private role-tailored topic generation (see [ADR 0002](0002-per-user-provider-keys.md)). Requiring Anthropic alone excluded speakers who already pay for OpenAI and prefer not to create a second LLM billing account.

## Decision

- **Anthropic and OpenAI as first-class speaker-supplied AI providers.** Speakers can save an Anthropic key, an OpenAI key, or both on the Account page.
- **Deepgram remains required for transcription.** The three measured dimensions (Clarity, Fluency, and Rhythm) depend on Deepgram's per-word timestamps and recognition confidence ([ADR 0001](0001-deepgram-transcripts-and-hybrid-scoring.md)), so OpenAI audio transcription does not replace Deepgram.
- **One active AI provider per speaker (`users.llm_provider`).** Rather than adding per-recording or per-re-assess pickers, each speaker has a single active AI provider:
  - Saving a speaker's first LLM key automatically makes it active.
  - Saving a second LLM key keeps the current active provider unchanged.
  - When both keys are saved, the speaker can switch the active provider on the Account page.
  - Removing the active LLM key transactionally switches to the remaining saved LLM key (or clears `users.llm_provider` to `null` if none remain).
- **Minimal decryption and no silent cross-provider fallback.** Every speaker-keyed AI operation resolves `users.llm_provider` first and decrypts only that single provider's key (plus Deepgram during Assessment). If the active provider fails (rejected key, outage, refusal), the operation fails cleanly with a provider-named message and never silently charges the speaker's other saved key.
- **Pinned curated models per provider** (keeping scores consistent within each provider rather than exposing model dropdowns):
  - **Assessment, Role Brief extraction, and Progress insight**: `claude-opus-5-5` (Anthropic) and `gpt-5.4` (OpenAI), with high thinking/reasoning effort for judging.
  - **Private role-tailored topics**: `TOPIC_MODEL` (`claude-haiku-4-5-20251001`) for Anthropic and `gpt-5-mini` (with minimal reasoning) for OpenAI.
  - **Shared server-side topic generation** stays Anthropic-only via `ANTHROPIC_API_KEY`.
- **Provider-agnostic structured LLM layer (`src/lib/llm/`).** Both adapters stream with `maxRetries: 0` (so a failure never multiplies BYOK charges), use strict JSON Schema structured outputs derived from the shared Zod schemas (Anthropic `beta.messages.stream` and OpenAI Responses API `responses.stream`), check refusals before JSON parsing, raise typed `LlmAuthError` / `LlmRefusalError`, and redact API keys in logs.
- **Assessment provenance without bumping `SCORING_VERSION`.** Completed assessments record nullable `llm_provider` and `llm_model` columns and display a subtle provenance label on the recording results page when recorded. Existing assessments keep `null` provenance cleanly and `SCORING_VERSION` remains at `5`.

## Considered Options

- **Anthropic only**: keeps one SDK, but blocks speakers who only hold OpenAI billing accounts.
- **OpenAI-compatible arbitrary base URLs / user model pickers**: increases prompt, schema, and scoring-calibration fragility across untested endpoints and models.
- **Silent failover between saved keys**: hides broken keys and unexpectedly bills a provider the speaker did not select as active.
