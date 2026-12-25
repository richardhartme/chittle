# Speakers bring their own provider keys for assessment

Anyone can sign up with a magic link, and assessment costs money on every recording, so each speaker pays for their own: they enter a Deepgram key for transcription plus an Anthropic or OpenAI key (or both, with one active at a time — see [ADR 0004](0004-multi-provider-llm-support.md)) on the Account page. There's no fallback to a server key, so a sign-up can never spend the operator's money. Keys are encrypted at rest with AES-256-GCM under a server-held `ENCRYPTION_KEY`, are checked with a test call when saved, are only ever shown masked, are decrypted minimally (only the single provider key needed for an operation), and are deleted with the account.

Shared topic generation deliberately keeps the server's `ANTHROPIC_API_KEY`. Generated shared topics are used by every speaker and are cheap (Haiku, ten at a time), so it would be odd to charge one speaker's key for topics everyone uses. Private role-tailored topic generation uses the speaker's active AI provider key.

## Considered Options

- **Server keys only**: simplest, but costs are uncapped while sign-up is open.
- **Per-user keys with server fallback**: convenient, but any sign-up spends the operator's money.
