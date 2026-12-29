import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users, organizationMemberships, type Membership, type User } from "@/db/schema";
import { newId } from "@/lib/ids";
import { HttpError } from "@/lib/http";

/**
 * Session-based authentication.
 *
 * - The browser holds an opaque random token in an httpOnly, SameSite=Lax cookie.
 * - Only the SHA-256 of that token is stored in `sessions`, so a database leak
 *   does not hand over live sessions.
 * - Every sensitive route calls `requireUser()` / `requireAgent()`; role checks
 *   are server-side only. Front-end role checks are cosmetic.
 */

export const SESSION_COOKIE = "sr_session";
const DEFAULT_TTL_DAYS = 7;

export type AuthUser = Pick<User, "id" | "name" | "email" | "role" |"status">;

export type AuthSession = {
  user: AuthUser;
  sessionId: string;
  csrfToken: string;
};

function ttlMs(): number {
  const days = Number(process.env.SESSION_TTL_DAYS ?? DEFAULT_TTL_DAYS);
  return (Number.isFinite(days) && days > 0 ? days : DEFAULT_TTL_DAYS) * 86_400_000;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function issueSessionToken(): { token: string; csrfToken: string } {
  return {
    token: randomBytes(32).toString("base64url"),
    csrfToken: randomBytes(24).toString("base64url"),
  };
}

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null } = {},
): Promise<{ token: string; csrfToken: string }> {
  const { token, csrfToken } = issueSessionToken();
  await db.insert(sessions).values({
    id: newId("ses"),
    userId,
    tokenHash: hashToken(token),
    csrfToken,
    userAgent: (meta.userAgent ?? "").slice(0, 300) || null,
    expiresAt: new Date(Date.now() + ttlMs()),
  });
  return { token, csrfToken };
}

export async function destroySession(token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function destroyAllSessions(userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Resolves the current session, pruning it when expired. Returns null otherwise. */
export async function getSession(): Promise<AuthSession | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const rows = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  if (row.user.status !== "active") return null;

  // Keep last-seen fresh without writing on every single request.
  if (Date.now() - row.session.lastSeenAt.getTime() > 60_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: new Date() })
      .where(eq(sessions.id, row.session.id));
  }

  return {
    sessionId: row.session.id,
    csrfToken: row.session.csrfToken,
    user: {
      id: row.user.id,
      name: row.user.name,
      email: row.user.email,
      role: row.user.role,
      status: row.user.status,
    },
  };
}

/** Route-handler cookie write — must not be called from a server component. */
export async function setSessionCookie(token: string, csrfToken: string): Promise<void> {
  const store = await cookies();
  const secure = (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https://");
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: Math.floor(ttlMs() / 1000),
  });
  // Readable by the client so it can echo the CSRF token in a header.
  store.set("sr_csrf", csrfToken, {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: Math.floor(ttlMs() / 1000),
  });
}

export async function clearSessionCookies(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  store.set("sr_csrf", "", { httpOnly: false, sameSite: "lax", path: "/", maxAge: 0 });
}

/* ------------------------------------------------------------- guards */

export async function requireUser(): Promise<AuthSession> {
  const session = await getSession();
  if (!session) throw new HttpError("Sign in to continue.", 401, "unauthenticated");
  return session;
}

export async function requireRole(...roles: string[]): Promise<AuthSession> {
  const session = await requireUser();
  if (!roles.includes(session.user.role)) {
    throw new HttpError("You do not have permission to do that.", 403, "forbidden");
  }
  return session;
}

/**
 * Resolves the caller's active membership in an organization. Agents and
 * administrators reach workspace data only through this — never through a
 * client-supplied id.
 */
export async function requireMembership(
  organizationId: string,
  allowedRoles: Array<Membership["role"]> = ["owner", "admin", "agent"],
): Promise<{ session: AuthSession; membership: Membership }> {
  const session = await requireUser();
  const rows = await db
    .select()
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.userId, session.user.id),
        eq(organizationMemberships.status, "active"),
      ),
    )
    .limit(1);

  const membership = rows[0];
  if (!membership || !allowedRoles.includes(membership.role)) {
    throw new HttpError("This workspace is not available to your account.", 403, "forbidden");
  }
  return { session, membership };
}

/** True when the caller holds a staff role (owner/admin/agent) in the workspace. */
export async function isStaffFor(
  session: AuthSession,
  organizationId: string,
): Promise<boolean> {
  if (session.user.role === "admin" || session.user.role === "agent") {
    const rows = await db
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.userId, session.user.id),
          eq(organizationMemberships.status, "active"),
        ),
      )
      .limit(1);
    const membership = rows[0];
    return Boolean(membership && ["owner", "admin", "agent"].includes(membership.role));
  }
  return false;
}

/** The caller must be the customer who owns the conversation. */
export async function assertConversationCustomer(
  conversation: { customerId: string; organizationId: string },
  session: AuthSession,
): Promise<void> {
  if (conversation.customerId !== session.user.id) {
    throw new HttpError("Support request not found.", 404, "not_found");
  }
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
