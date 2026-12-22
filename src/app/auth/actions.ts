"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { consumeMagicLink, normaliseEmail, requestMagicLink } from "@/lib/auth/magic-link";
import { createSession, destroySession } from "@/lib/auth/session";
import { formString } from "@/lib/forms";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

type LoginLinkFormState = { error?: string; sent?: boolean } | undefined;

const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 15;
const LOGIN_EMAIL_LIMIT = 5;

export async function requestLoginLink(_prev: LoginLinkFormState, formData: FormData): Promise<LoginLinkFormState> {
  const email = z.email().safeParse(normaliseEmail(formString(formData, "email")));
  if (!email.success) return { error: "Enter a valid email address." };

  const ip = getClientIp(await headers());
  const ipLimit = checkRateLimit({ key: `login:ip:${ip}`, limit: LOGIN_IP_LIMIT, windowMs: LOGIN_RATE_WINDOW_MS });
  if (!ipLimit.allowed) {
    return { error: "Too many sign-in requests. Try again in a few minutes." };
  }
  const emailLimit = checkRateLimit({
    key: `login:email:${email.data}`,
    limit: LOGIN_EMAIL_LIMIT,
    windowMs: LOGIN_RATE_WINDOW_MS,
  });
  if (!emailLimit.allowed) {
    return { error: "Too many sign-in requests. Try again in a few minutes." };
  }

  try {
    await requestMagicLink(email.data);
  } catch (err) {
    console.error("Failed to send magic link", err);
    return { error: "Couldn't send your sign-in link. Try again." };
  }
  return { sent: true };
}

export async function verifyLoginLink(formData: FormData) {
  const user = await consumeMagicLink(formString(formData, "token"));
  if (!user) redirect("/login?error=invalid");

  await destroySession();
  await createSession(user.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/");
}
