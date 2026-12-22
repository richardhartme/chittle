import { vi } from "vitest";

import { providerKeys, type Provider } from "@/db/schema";
import { encrypt } from "@/lib/crypto";
import { db } from "@/test/db";

/** Deterministic 32-byte key (base64) so tests never depend on ambient shell environment variables. */
export const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

/** Saves provider keys for `userId` without checking them with the providers, stubbing a deterministic `ENCRYPTION_KEY`. */
export async function saveTestKeys(
  userId: string,
  keys: Partial<Record<Provider, string>> = { deepgram: "dg-test-key", anthropic: "sk-test-key" },
) {
  vi.stubEnv("ENCRYPTION_KEY", TEST_ENCRYPTION_KEY);
  for (const [provider, key] of Object.entries(keys)) {
    await db.insert(providerKeys).values({
      userId,
      provider: provider as Provider,
      encryptedKey: encrypt(key),
      keyHint: key.slice(-4),
    });
  }
}
