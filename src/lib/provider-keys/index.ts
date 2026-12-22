import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { provider, providerKeys, type Provider } from "@/db/schema";
import { canEncrypt, decrypt, encrypt } from "@/lib/crypto";
import { redactForLogs } from "@/lib/logging";
import { checkRateLimit } from "@/lib/rate-limit";

import { checkProviderKey } from "./check";

const PROVIDER_KEY_CHECK_LIMIT = 10;
const PROVIDER_KEY_CHECK_WINDOW_MS = 10 * 60 * 1000;
const MIN_HINT_KEY_LENGTH = 8;

export const providers = provider.enumValues;

/** How each provider is shown to the speaker, and where they create a key. */
export const providerDetails: Record<Provider, { label: string; keysUrl: string }> = {
  deepgram: { label: "Deepgram", keysUrl: "https://console.deepgram.com/" },
  anthropic: { label: "Anthropic", keysUrl: "https://platform.claude.com/settings/keys" },
};

type SaveResult = { saved: true } | { error: string };

export type ProviderKeyLookup = { status: "ok"; key: string } | { status: "missing" } | { status: "unreadable" };

/** Checks a key with its provider and, if it's accepted, stores it encrypted, replacing any earlier one. */
export async function saveProviderKey(userId: string, which: Provider, key: string): Promise<SaveResult> {
  const trimmed = key.trim();
  if (!trimmed) return { error: "Paste a key to save." };
  if (/\s/.test(trimmed)) return { error: "Provider keys can't contain spaces or line breaks." };

  // Checked before the key goes anywhere, so a misconfigured server never sends it to the provider.
  if (!canEncrypt()) {
    return { error: "This server can't save keys because its ENCRYPTION_KEY is missing or invalid." };
  }

  const limit = checkRateLimit({
    key: `provider-key-check:user:${userId}`,
    limit: PROVIDER_KEY_CHECK_LIMIT,
    windowMs: PROVIDER_KEY_CHECK_WINDOW_MS,
  });
  if (!limit.allowed) {
    return { error: "Too many key checks. Try again in a few minutes." };
  }

  const check = await checkProviderKey(which, trimmed);
  if (check === "rejected") return { error: "The provider rejected that key." };
  if (check === "unavailable") return { error: "Couldn't check the key. Try again." };

  const keyHint = trimmed.length < MIN_HINT_KEY_LENGTH ? "••••" : trimmed.slice(-4);
  const values = { encryptedKey: encrypt(trimmed), keyHint, updatedAt: sql`now()` };
  await db
    .insert(providerKeys)
    .values({ userId, provider: which, ...values })
    .onConflictDoUpdate({ target: [providerKeys.userId, providerKeys.provider], set: values });
  return { saved: true };
}

export async function removeProviderKey(userId: string, which: Provider): Promise<void> {
  await db.delete(providerKeys).where(and(eq(providerKeys.userId, userId), eq(providerKeys.provider, which)));
}

/** The last four characters of each saved key (or a safe mask for short keys), safe to show the speaker. */
export async function getProviderKeyHints(userId: string): Promise<Partial<Record<Provider, string>>> {
  const rows = await db
    .select({ provider: providerKeys.provider, keyHint: providerKeys.keyHint })
    .from(providerKeys)
    .where(eq(providerKeys.userId, userId));
  return Object.fromEntries(rows.map((r) => [r.provider, r.keyHint]));
}

function decryptStoredKey(userId: string, which: Provider, encryptedKey: string): string | null {
  try {
    return decrypt(encryptedKey);
  } catch (err) {
    console.error(`Couldn't decrypt ${which} provider key for user ${userId}:`, redactForLogs(err, [encryptedKey]));
    return null;
  }
}

/**
 * Fetches and decrypts a single provider key for the speaker without loading other providers'
 * keys into memory. Returns `{ status: "unreadable" }` if decryption fails (e.g. rotated key).
 */
export async function getProviderKey(userId: string, which: Provider): Promise<ProviderKeyLookup> {
  const [row] = await db
    .select({ encryptedKey: providerKeys.encryptedKey })
    .from(providerKeys)
    .where(and(eq(providerKeys.userId, userId), eq(providerKeys.provider, which)));
  if (!row) return { status: "missing" };

  const decrypted = decryptStoredKey(userId, which, row.encryptedKey);
  if (decrypted === null) return { status: "unreadable" };
  return { status: "ok", key: decrypted };
}

/** Decrypted keys, for server-side use only: never send these to the client or write them to logs. */
export async function getProviderKeys(userId: string): Promise<Partial<Record<Provider, string>>> {
  const rows = await db
    .select({ provider: providerKeys.provider, encryptedKey: providerKeys.encryptedKey })
    .from(providerKeys)
    .where(eq(providerKeys.userId, userId));
  const result: Partial<Record<Provider, string>> = {};
  for (const row of rows) {
    const decrypted = decryptStoredKey(userId, row.provider, row.encryptedKey);
    if (decrypted !== null) result[row.provider] = decrypted;
  }
  return result;
}

/** True when the speaker has saved every key assessment needs. */
export async function hasProviderKeys(userId: string): Promise<boolean> {
  const hints = await getProviderKeyHints(userId);
  return providers.every((p) => p in hints);
}
