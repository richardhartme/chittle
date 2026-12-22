import { and, eq, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { db } from "@/db";
import { magicLinks, users } from "@/db/schema";
import { env } from "@/lib/env";

import { sendMagicLinkEmail } from "./email";
import { generateToken, hashToken } from "./tokens";

const MAGIC_LINK_TTL_MINUTES = 15;

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Removes expired or already-consumed magic-link rows. */
export async function pruneMagicLinks(): Promise<void> {
  await db.delete(magicLinks).where(or(lte(magicLinks.expiresAt, sql`now()`), isNotNull(magicLinks.consumedAt)));
}

export async function requestMagicLink(email: string): Promise<void> {
  const normalised = normaliseEmail(email);
  const token = generateToken();
  await pruneMagicLinks();
  await db.insert(magicLinks).values({
    email: normalised,
    tokenHash: hashToken(token),
    expiresAt: sql`now() + make_interval(mins => ${MAGIC_LINK_TTL_MINUTES})`,
  });
  await sendMagicLinkEmail(normalised, `${env.appUrl}/auth/verify?token=${token}`);
}

/**
 * Consumes a magic-link token and returns the user it signs in, creating the
 * account on first use. Returns null if the token is unknown, used or expired.
 */
export async function consumeMagicLink(token: string) {
  if (!token.trim()) return null;

  return db.transaction(async (tx) => {
    const [link] = await tx
      .update(magicLinks)
      .set({ consumedAt: sql`now()` })
      .where(
        and(
          eq(magicLinks.tokenHash, hashToken(token)),
          isNull(magicLinks.consumedAt),
          gt(magicLinks.expiresAt, sql`now()`),
        ),
      )
      .returning({ email: magicLinks.email });
    if (!link) return null;

    const [inserted] = await tx
      .insert(users)
      .values({ email: link.email })
      .onConflictDoNothing({ target: users.email })
      .returning();
    if (inserted) return inserted;

    const [existing] = await tx.select().from(users).where(eq(users.email, link.email));
    return existing ?? null;
  });
}
