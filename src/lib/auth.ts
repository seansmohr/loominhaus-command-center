import "server-only";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { verifyOwnerPassword } from "@/lib/password";
import { readSession, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/session";

export async function getSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return readSession(token, env("SESSION_SECRET") ?? "");
}

export async function requireSession() {
  const session = await getSession();
  if (!session) {
    const error = new Error("Unauthorized");
    (error as Error & { status: number }).status = 401;
    throw error;
  }
  return session;
}

export async function startOwnerSession() {
  const secret = env("SESSION_SECRET");
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET must be at least 16 characters");
  }
  const token = signSession(
    { role: "owner", exp: Date.now() + 7 * 24 * 60 * 60 * 1000 },
    secret,
  );
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function checkOwnerPassword(password: string) {
  return verifyOwnerPassword(password, env("OWNER_PASSWORD"));
}
