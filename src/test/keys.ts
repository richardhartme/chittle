import { eq } from "drizzle-orm";
import { vi } from "vitest";

import { providerKeys, users, type LlmProvider, type Provider } from "@/db/schema";
import { encrypt } from "@/lib/crypto";
import { isLlmProvider } from "@/lib/provider-keys";
import { db } from "@/test/db";

/** Deterministic 32-byte key (base64) so tests never depend on ambient shell environment variables. */
export const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

/**
 * Saves provider keys for `userId` without checking them with the providers, stubbing a
 * deterministic `ENCRYPTION_KEY` and keeping `users.llmProvider` in sync.
 */
export async function saveTestKeys(
  userId: string,
  keys: Partial<Record<Provider, string>> = { deepgram: "dg-test-key", anthropic: "sk-test-key" },
  activeLlmProvider?: LlmProvider,
) {
  vi.stubEnv("ENCRYPTION_KEY", TEST_ENCRYPTION_KEY);
  let firstLlm: LlmProvider | undefined;
  for (const [provider, key] of Object.entries(keys)) {
    if (key === undefined) continue;
    const encryptedKey = encrypt(key);
    const keyHint = key.slice(-4);
    await db
      .insert(providerKeys)
      .values({
        userId,
        provider: provider as Provider,
        encryptedKey,
        keyHint,
      })
      .onConflictDoUpdate({
        target: [providerKeys.userId, providerKeys.provider],
        set: { encryptedKey, keyHint },
      });
    if (!firstLlm && isLlmProvider(provider)) firstLlm = provider;
  }

  const nextActive = activeLlmProvider ?? firstLlm;
  if (nextActive) {
    const [existing] = await db.select({ llmProvider: users.llmProvider }).from(users).where(eq(users.id, userId));
    if (activeLlmProvider || !existing?.llmProvider) {
      await db.update(users).set({ llmProvider: nextActive }).where(eq(users.id, userId));
    }
  }
}
