import { and, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import { providerKeys, users, type LlmProvider, type Provider } from "@/db/schema";
import { canEncrypt, decrypt, encrypt } from "@/lib/crypto";
import { redactForLogs } from "@/lib/logging";
import { checkRateLimit } from "@/lib/rate-limit";

import { checkProviderKey } from "./check";
import { isLlmProvider, llmProviders, providerDetails, providers } from "./metadata";

const PROVIDER_KEY_CHECK_LIMIT = 10;
const PROVIDER_KEY_CHECK_WINDOW_MS = 10 * 60 * 1000;
const MIN_HINT_KEY_LENGTH = 8;

export { isLlmProvider, llmProviders, providerDetails, providers };

type SaveResult = { saved: true } | { error: string };

export type ProviderKeyLookup = { status: "ok"; key: string } | { status: "missing" } | { status: "unreadable" };

export type ActiveLlmKeyLookup =
  | { status: "ok"; provider: LlmProvider; key: string }
  | { status: "missing" }
  | { status: "unreadable"; provider: LlmProvider };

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

  if (isLlmProvider(which)) {
    await db.transaction(async (tx) => {
      await tx
        .insert(providerKeys)
        .values({ userId, provider: which, ...values })
        .onConflictDoUpdate({ target: [providerKeys.userId, providerKeys.provider], set: values });

      const [user] = await tx.select({ llmProvider: users.llmProvider }).from(users).where(eq(users.id, userId));
      const savedLlmRows = await tx
        .select({ provider: providerKeys.provider })
        .from(providerKeys)
        .where(and(eq(providerKeys.userId, userId), inArray(providerKeys.provider, [...llmProviders])));
      const savedLlm = new Set(savedLlmRows.map((row) => row.provider));

      if (!user?.llmProvider || !savedLlm.has(user.llmProvider)) {
        await tx.update(users).set({ llmProvider: which }).where(eq(users.id, userId));
      }
    });
  } else {
    await db
      .insert(providerKeys)
      .values({ userId, provider: which, ...values })
      .onConflictDoUpdate({ target: [providerKeys.userId, providerKeys.provider], set: values });
  }

  return { saved: true };
}

export async function removeProviderKey(userId: string, which: Provider): Promise<void> {
  if (!isLlmProvider(which)) {
    await db.delete(providerKeys).where(and(eq(providerKeys.userId, userId), eq(providerKeys.provider, which)));
    return;
  }

  await db.transaction(async (tx) => {
    await tx.delete(providerKeys).where(and(eq(providerKeys.userId, userId), eq(providerKeys.provider, which)));

    const [user] = await tx.select({ llmProvider: users.llmProvider }).from(users).where(eq(users.id, userId));
    if (user?.llmProvider !== which) return;

    const remainingRows = await tx
      .select({ provider: providerKeys.provider })
      .from(providerKeys)
      .where(and(eq(providerKeys.userId, userId), inArray(providerKeys.provider, [...llmProviders])));
    const remainingSet = new Set(remainingRows.map((row) => row.provider));
    const fallback = llmProviders.find((p) => remainingSet.has(p)) ?? null;

    await tx.update(users).set({ llmProvider: fallback }).where(eq(users.id, userId));
  });
}

/** Switches the speaker's active AI provider, requiring that a key for `which` is already saved. */
export async function setActiveLlmProvider(userId: string, which: LlmProvider): Promise<SaveResult> {
  const [saved] = await db
    .select({ provider: providerKeys.provider })
    .from(providerKeys)
    .where(and(eq(providerKeys.userId, userId), eq(providerKeys.provider, which)));
  if (!saved) {
    return { error: `Save an ${providerDetails[which].label} key before making it active.` };
  }

  await db.update(users).set({ llmProvider: which }).where(eq(users.id, userId));
  return { saved: true };
}

/**
 * Resolves the speaker's active AI provider without loading or decrypting any stored keys.
 * Falls back defensively to a saved LLM provider if `users.llmProvider` is null or desynced.
 */
export async function getActiveLlmProvider(userId: string): Promise<LlmProvider | null> {
  const [[user], savedLlmRows] = await Promise.all([
    db.select({ llmProvider: users.llmProvider }).from(users).where(eq(users.id, userId)),
    db
      .select({ provider: providerKeys.provider })
      .from(providerKeys)
      .where(and(eq(providerKeys.userId, userId), inArray(providerKeys.provider, [...llmProviders]))),
  ]);

  const savedLlm = new Set(savedLlmRows.map((row) => row.provider));
  if (user?.llmProvider && savedLlm.has(user.llmProvider)) return user.llmProvider;
  return llmProviders.find((p) => savedLlm.has(p)) ?? null;
}

/**
 * Resolves the speaker's active AI provider and decrypts only that single provider's key
 * (ADR 0002), leaving any other saved LLM key untouched in memory.
 */
export async function getActiveLlmProviderKey(userId: string): Promise<ActiveLlmKeyLookup> {
  const active = await getActiveLlmProvider(userId);
  if (!active) return { status: "missing" };

  const lookup = await getProviderKey(userId, active);
  if (lookup.status === "missing") return { status: "missing" };
  if (lookup.status === "unreadable") return { status: "unreadable", provider: active };
  return { status: "ok", provider: active, key: lookup.key };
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

/** True when the given key hints include at least one AI provider key (Anthropic or OpenAI). */
export function hasLlmProviderKey(hints: Partial<Record<Provider, string>>): boolean {
  return llmProviders.some((p) => p in hints);
}

/** True when the speaker has saved at least one AI provider key (Anthropic or OpenAI). */
export async function hasLlmKey(userId: string): Promise<boolean> {
  return hasLlmProviderKey(await getProviderKeyHints(userId));
}

/** True when the speaker has saved Deepgram plus at least one AI provider key. */
export async function hasProviderKeys(userId: string): Promise<boolean> {
  const hints = await getProviderKeyHints(userId);
  return "deepgram" in hints && hasLlmProviderKey(hints);
}
