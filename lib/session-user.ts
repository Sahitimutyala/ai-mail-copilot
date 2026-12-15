import "server-only";
import { headers } from "next/headers";
import { getToken, type JWT } from "next-auth/jwt";

export interface SessionUser {
  /** Google's stable account id — the owner key for per-user data */
  id: string;
  email: string;
}

/**
 * Resolves the signed-in user from the encrypted Auth.js session cookie.
 *
 * The id comes ONLY from the server-verified cookie — never from the request
 * body or URL — so a caller can't claim to be someone else.
 *
 * Returns null when there is no session, or when the session predates the
 * googleId field (the user just needs to sign in again once).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const requestHeaders = await headers();
  const secure = (requestHeaders.get("x-forwarded-proto") ?? "").includes(
    "https"
  );
  const jwt = (await getToken({
    req: { headers: requestHeaders },
    secret: process.env.AUTH_SECRET!,
    secureCookie: secure,
  })) as JWT | null;

  if (!jwt?.googleId || jwt.error) return null;
  return { id: jwt.googleId, email: jwt.email ?? "" };
}
