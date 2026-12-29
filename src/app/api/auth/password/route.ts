import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { enforceRateLimit, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { hashPassword, validatePassword, verifyPassword } from "@/lib/password";
import { createSession, getSession, setSessionCookie } from "@/lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Change password. Every existing session for the account is revoked first, so
 * a stolen cookie stops working the moment the rightful owner rotates the
 * secret. The caller is then issued a fresh session and stays signed in.
 */
export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) throw new HttpError("Sign in to continue.", 401, "unauthenticated");
    enforceRateLimit(req, `auth:password:${session.user.id}`, { limit: 5, windowMs: 15 * 60_000 });

    const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(req);
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

    const policyError = validatePassword(newPassword);
    if (policyError) throw new HttpError(policyError);
    if (newPassword === currentPassword) {
      throw new HttpError("Choose a password different from your current one.");
    }

    const rows = await db.select().from(users).where(eq(users.id, session.user.id)).limit(1);
    const user = rows[0];
    if (!user) throw new HttpError("Account not found.", 404);

    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      await recordAudit({
        userId: user.id,
        action: AUDIT_ACTIONS.USER_LOGIN_FAILED,
        resourceType: "user",
        resourceId: user.id,
        metadata: { context: "password_change" },
      });
      throw new HttpError("That password is not correct.", 401, "invalid_credentials");
    }

    await db
      .update(users)
      .set({ passwordHash: await hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await db.delete(sessions).where(eq(sessions.userId, user.id));

    const { token, csrfToken } = await createSession(user.id, {
      userAgent: req.headers.get("user-agent"),
    });
    await setSessionCookie(token, csrfToken);

    await recordAudit({
      userId: user.id,
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      resourceType: "user",
      resourceId: user.id,
    });

    return ok({ ok: true, otherSessionsRevoked: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
