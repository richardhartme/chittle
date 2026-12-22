import { eq } from "drizzle-orm";

import { db } from "@/db";
import { magicLinks, recordings, users } from "@/db/schema";

import { normaliseEmail } from "./magic-link";

/**
 * Deletes a speaker's account and database records atomically in a single transaction.
 * Recordings are removed explicitly before `users` so deletion does not rely on implicit FK
 * trigger order between `recordings.user_id` (CASCADE) and `recordings.topic_id` (RESTRICT).
 * Pending magic links for the email are also revoked so a recent link cannot recreate the account.
 */
export async function deleteUserAccount(userId: string, email: string): Promise<void> {
  const normalised = normaliseEmail(email);
  await db.transaction(async (tx) => {
    await tx.delete(recordings).where(eq(recordings.userId, userId));
    await tx.delete(magicLinks).where(eq(magicLinks.email, normalised));
    await tx.delete(users).where(eq(users.id, userId));
  });
}
