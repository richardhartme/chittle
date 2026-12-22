import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { magicLinks, sessions, users } from "@/db/schema";
import { sendMagicLinkEmail } from "@/lib/auth/email";
import { hashToken } from "@/lib/auth/tokens";
import { resetRateLimits, setRateLimitClock } from "@/lib/rate-limit";
import { signIn } from "@/test/auth";
import { db, resetDb } from "@/test/db";
import { formDataOf as form } from "@/test/form";
import { cookieJar, redirectedTo, requestHeaders, resetNextMocks } from "@/test/next";

import { logout, requestLoginLink, verifyLoginLink } from "./actions";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));
vi.mock("next/headers", async () => (await import("@/test/next")).headersMock);
vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);
vi.mock("@/lib/auth/email", () => ({ sendMagicLinkEmail: vi.fn().mockResolvedValue(undefined) }));

beforeEach(async () => {
  await resetNextMocks();
  await resetDb();
  resetRateLimits();
  vi.mocked(sendMagicLinkEmail).mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.restoreAllMocks());

describe("requestLoginLink", () => {
  it("emails a link and reports success", async () => {
    expect(await requestLoginLink(undefined, form({ email: "a@example.com" }))).toEqual({ sent: true });

    expect(sendMagicLinkEmail).toHaveBeenCalledWith("a@example.com", expect.stringContaining("/auth/verify?token="));
    expect(await db.select().from(magicLinks)).toHaveLength(1);
  });

  it("normalises the address", async () => {
    await requestLoginLink(undefined, form({ email: "  Ada@Example.COM " }));
    expect(sendMagicLinkEmail).toHaveBeenCalledWith("ada@example.com", expect.any(String));
  });

  it.each(["", "not-an-email", "a@", "@example.com", "a b@example.com"])("rejects %j", async (email) => {
    expect(await requestLoginLink(undefined, form({ email }))).toEqual({ error: "Enter a valid email address." });
    expect(sendMagicLinkEmail).not.toHaveBeenCalled();
  });

  it("rejects a missing email field", async () => {
    expect(await requestLoginLink(undefined, new FormData())).toEqual({ error: "Enter a valid email address." });
  });

  it("returns a friendly error if sending fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(sendMagicLinkEmail).mockRejectedValue(new Error("smtp down"));

    expect(await requestLoginLink(undefined, form({ email: "a@example.com" }))).toEqual({
      error: "Couldn't send your sign-in link. Try again.",
    });
  });

  it("rate-limits repeated requests for the same normalised email and resets after the window", async () => {
    let now = 1_000_000;
    setRateLimitClock(() => now);

    for (let i = 0; i < 5; i++) {
      requestHeaders.set("x-forwarded-for", `203.0.113.${i + 1}`);
      const variant = i % 2 === 0 ? "ada@example.com" : "  ADA@Example.COM ";
      expect(await requestLoginLink(undefined, form({ email: variant }))).toEqual({ sent: true });
    }

    requestHeaders.set("x-forwarded-for", "203.0.113.99");
    expect(await requestLoginLink(undefined, form({ email: "Ada@example.com" }))).toEqual({
      error: "Too many sign-in requests. Try again in a few minutes.",
    });
    expect(sendMagicLinkEmail).toHaveBeenCalledTimes(5);

    // Another email address from a fresh IP is unaffected.
    expect(await requestLoginLink(undefined, form({ email: "other@example.com" }))).toEqual({ sent: true });

    // Once the 15-minute window elapses, the throttled email can request a link again.
    now += 15 * 60 * 1000;
    expect(await requestLoginLink(undefined, form({ email: "ada@example.com" }))).toEqual({ sent: true });
  });

  it("rate-limits repeated requests from the same IP address and resets after the window", async () => {
    let now = 2_000_000;
    setRateLimitClock(() => now);
    requestHeaders.set("x-forwarded-for", "198.51.100.10, 10.0.0.1");

    for (let i = 0; i < 15; i++) {
      expect(await requestLoginLink(undefined, form({ email: `speaker-${i}@example.com` }))).toEqual({ sent: true });
    }

    expect(await requestLoginLink(undefined, form({ email: "speaker-15@example.com" }))).toEqual({
      error: "Too many sign-in requests. Try again in a few minutes.",
    });
    expect(sendMagicLinkEmail).toHaveBeenCalledTimes(15);

    // A different client IP is still allowed.
    requestHeaders.set("x-forwarded-for", "198.51.100.11");
    expect(await requestLoginLink(undefined, form({ email: "speaker-15@example.com" }))).toEqual({ sent: true });

    // Once the 15-minute window elapses, the original IP is allowed again.
    now += 15 * 60 * 1000;
    requestHeaders.set("x-forwarded-for", "198.51.100.10");
    expect(await requestLoginLink(undefined, form({ email: "speaker-16@example.com" }))).toEqual({ sent: true });
  });
});

describe("verifyLoginLink", () => {
  async function issueToken(email = "a@example.com") {
    await requestLoginLink(undefined, form({ email }));
    const link = vi.mocked(sendMagicLinkEmail).mock.calls.at(-1)![1];
    return new URL(link).searchParams.get("token")!;
  }

  it("signs the user in and redirects to the dashboard", async () => {
    const token = await issueToken();

    expect(await redirectedTo(() => verifyLoginLink(form({ token })))).toBe("/");

    const [user] = await db.select().from(users);
    expect(user.email).toBe("a@example.com");
    const [session] = await db.select().from(sessions);
    expect(session.userId).toBe(user.id);
    expect(session.tokenHash).toBe(hashToken(cookieJar.get("chittle_session")!.value));
  });

  it("redirects to the login page for an invalid token", async () => {
    expect(await redirectedTo(() => verifyLoginLink(form({ token: "bogus" })))).toBe("/login?error=invalid");
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(cookieJar.size).toBe(0);
  });

  it("redirects to the login page when no token is given", async () => {
    expect(await redirectedTo(() => verifyLoginLink(new FormData()))).toBe("/login?error=invalid");
  });

  it("rejects a token that has already been used", async () => {
    const token = await issueToken();
    await redirectedTo(() => verifyLoginLink(form({ token })));

    expect(await redirectedTo(() => verifyLoginLink(form({ token })))).toBe("/login?error=invalid");
    expect(await db.select().from(sessions)).toHaveLength(1);
  });

  it("revokes an existing session row when re-verifying or switching accounts", async () => {
    await signIn("alice@example.com");
    const oldToken = cookieJar.get("chittle_session")!.value;

    const bobToken = await issueToken("bob@example.com");
    expect(await redirectedTo(() => verifyLoginLink(form({ token: bobToken })))).toBe("/");

    const allSessions = await db.select().from(sessions);
    expect(allSessions).toHaveLength(1);
    expect(allSessions[0].tokenHash).not.toBe(hashToken(oldToken));
    expect(allSessions[0].tokenHash).toBe(hashToken(cookieJar.get("chittle_session")!.value));
    const [bob] = await db.select().from(users).where(eq(users.email, "bob@example.com"));
    expect(allSessions[0].userId).toBe(bob.id);
  });

  it("keeps an existing session intact when given an invalid token", async () => {
    await signIn("alice@example.com");
    const existingToken = cookieJar.get("chittle_session")!.value;

    expect(await redirectedTo(() => verifyLoginLink(form({ token: "bogus" })))).toBe("/login?error=invalid");

    const allSessions = await db.select().from(sessions);
    expect(allSessions).toHaveLength(1);
    expect(allSessions[0].tokenHash).toBe(hashToken(existingToken));
  });
});

describe("logout", () => {
  it("ends the session and redirects home", async () => {
    await signIn();

    expect(await redirectedTo(logout)).toBe("/");

    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(cookieJar.has("chittle_session")).toBe(false);
  });
});
