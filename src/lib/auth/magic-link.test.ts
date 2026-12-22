import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { magicLinks, users } from "@/db/schema";
import { db, resetDb } from "@/test/db";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("./email", () => ({ sendMagicLinkEmail: vi.fn().mockResolvedValue(undefined) }));

import { sendMagicLinkEmail } from "./email";
import { consumeMagicLink, normaliseEmail, pruneMagicLinks, requestMagicLink } from "./magic-link";
import { hashToken } from "./tokens";

beforeEach(async () => {
  await resetDb();
  vi.mocked(sendMagicLinkEmail).mockClear();
  vi.stubEnv("APP_URL", "https://chittle.test");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Requests a link and returns the raw token that was emailed. */
async function requestToken(email = "a@example.com"): Promise<string> {
  await requestMagicLink(email);
  const link = vi.mocked(sendMagicLinkEmail).mock.calls.at(-1)![1];
  return new URL(link).searchParams.get("token")!;
}

describe("normaliseEmail", () => {
  it("trims and lower-cases", () => {
    expect(normaliseEmail("  Ada@Example.COM \n")).toBe("ada@example.com");
  });
});

describe("requestMagicLink", () => {
  it("emails a link built from APP_URL containing the token", async () => {
    await requestMagicLink("a@example.com");

    expect(sendMagicLinkEmail).toHaveBeenCalledTimes(1);
    const [to, link] = vi.mocked(sendMagicLinkEmail).mock.calls[0];
    expect(to).toBe("a@example.com");
    expect(link).toMatch(/^https:\/\/chittle\.test\/auth\/verify\?token=[A-Za-z0-9_-]{43}$/);
  });

  it("stores only the hash of the token, expiring in 15 minutes", async () => {
    const before = Date.now();
    const token = await requestToken();

    const [row] = await db.select().from(magicLinks);
    expect(row.tokenHash).toBe(hashToken(token));
    expect(row.tokenHash).not.toBe(token);
    expect(row.email).toBe("a@example.com");
    expect(row.consumedAt).toBeNull();
    expect(row.expiresAt.getTime() - before).toBeGreaterThanOrEqual(15 * 60 * 1000 - 1000);
    expect(row.expiresAt.getTime() - before).toBeLessThanOrEqual(15 * 60 * 1000 + 5000);
  });

  it("issues a distinct token per request", async () => {
    const first = await requestToken();
    const second = await requestToken();
    expect(first).not.toBe(second);
    expect(await db.select().from(magicLinks)).toHaveLength(2);
  });

  it("normalises mixed-case and whitespace-padded emails internally", async () => {
    const first = await requestToken("  Ada@Example.COM \n");
    const [to] = vi.mocked(sendMagicLinkEmail).mock.calls[0];
    expect(to).toBe("ada@example.com");

    const firstUser = await consumeMagicLink(first);
    const secondUser = await consumeMagicLink(await requestToken("ada@example.com"));
    expect(firstUser?.email).toBe("ada@example.com");
    expect(secondUser?.id).toBe(firstUser?.id);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("sets expiresAt to exactly 15 minutes after createdAt on the Postgres clock", async () => {
    await requestMagicLink("a@example.com");

    const [row] = await db.select().from(magicLinks);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(15 * 60 * 1000);
  });

  it("prunes expired and consumed magic links opportunistically on new requests", async () => {
    const consumed = await requestToken("consumed@example.com");
    await consumeMagicLink(consumed);

    await requestToken("fresh@example.com");

    const remaining = await db.select().from(magicLinks);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].email).toBe("fresh@example.com");
  });
});

describe("pruneMagicLinks", () => {
  it("removes expired and consumed magic links while keeping active ones", async () => {
    const active = await requestToken("active@example.com");
    const consumed = await requestToken("consumed@example.com");
    const expired = await requestToken("expired@example.com");

    await consumeMagicLink(consumed);
    await db
      .update(magicLinks)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(magicLinks.tokenHash, hashToken(expired)));

    await pruneMagicLinks();

    const remaining = await db.select().from(magicLinks);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].tokenHash).toBe(hashToken(active));
  });
});

describe("consumeMagicLink", () => {
  it("creates the account on first use", async () => {
    const token = await requestToken("new@example.com");

    const user = await consumeMagicLink(token);

    expect(user).toMatchObject({ email: "new@example.com" });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("signs in the existing account on later use", async () => {
    const first = await consumeMagicLink(await requestToken("a@example.com"));
    const second = await consumeMagicLink(await requestToken("a@example.com"));

    expect(second?.id).toBe(first?.id);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("marks the link as consumed and refuses a second use", async () => {
    const token = await requestToken();

    expect(await consumeMagicLink(token)).not.toBeNull();
    expect(await consumeMagicLink(token)).toBeNull();

    const [row] = await db.select().from(magicLinks);
    expect(row.consumedAt).toBeInstanceOf(Date);
  });

  it("only lets one of several concurrent attempts succeed", async () => {
    const token = await requestToken();
    const results = await Promise.all(Array.from({ length: 5 }, () => consumeMagicLink(token)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("rejects an unknown or blank token without creating an account", async () => {
    await requestToken();
    expect(await consumeMagicLink("not-a-real-token")).toBeNull();
    expect(await consumeMagicLink("")).toBeNull();
    expect(await consumeMagicLink("   ")).toBeNull();
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it("rejects an expired token", async () => {
    const token = await requestToken();
    await db
      .update(magicLinks)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(magicLinks.tokenHash, hashToken(token)));

    expect(await consumeMagicLink(token)).toBeNull();
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it("rejects a token once its 15 minutes have passed on the database clock", async () => {
    const token = await requestToken();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 16 * 60 * 1000);

    expect(await consumeMagicLink(token)).toBeNull();
  });

  it("rolls back consuming the link if creating the user fails", async () => {
    const token = await requestToken("rollback@example.com");

    await db.execute(sql`
      create or replace function fail_user_insert() returns trigger as $$
      begin
        raise exception 'simulated db failure';
      end;
      $$ language plpgsql;
    `);
    await db.execute(sql`
      create trigger fail_user_insert_trigger
      before insert on users
      for each row execute function fail_user_insert();
    `);

    try {
      await expect(consumeMagicLink(token)).rejects.toThrow();
    } finally {
      await db.execute(sql`drop trigger if exists fail_user_insert_trigger on users`);
      await db.execute(sql`drop function if exists fail_user_insert`);
    }

    const [row] = await db.select().from(magicLinks);
    expect(row.consumedAt).toBeNull();
    expect(await consumeMagicLink(token)).toMatchObject({ email: "rollback@example.com" });
  });
});
