import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clean, enforceRateLimit, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { normaliseEmail, verifyPassword } from "@/lib/password";
import { createSession, setSessionCookie } from "@/lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Single sign-in endpoint for every role. The role is read from the database
 * after the password verifies — it is never supplied by the client, so a
 * customer cannot post their way into the agent desk.
 */
export async function POST(req: Request) {
  try {
    enforceRateLimit(req, "auth:login", { limit: 10, windowMs: 15 * 60_000 });

    const body = await readJson<{ email?: unknown; password?: unknown }>(req);
    const email = normaliseEmail(clean(body.email));
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) throw new HttpError("Enter your email address and password.");

    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];

    // Always run a comparison so a missing account and a wrong password take
    // comparable time and are not distinguishable by an attacker.
    const valid = user
      ? await verifyPassword(password, user.passwordHash)
      : await verifyPassword(password, "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidin");

    if (!user || !valid) {
      await recordAudit({
        userId: user?.id ?? null,
        action: AUDIT_ACTIONS.USER_LOGIN_FAILED,
        resourceType: "user",
        resourceId: user?.id ?? null,
        metadata: { email },
      });
      throw new HttpError("That email address and password combination is not correct.", 401, "invalid_credentials");
    }

    if (user.status !== "active") {
      throw new HttpError("This account has been suspended. Contact your workspace administrator.", 403, "account_suspended");
    }

    const { token, csrfToken } = await createSession(user.id, {
      userAgent: req.headers.get("user-agent"),
    });
    await setSessionCookie(token, csrfToken);

    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await recordAudit({
      userId: user.id,
      action: AUDIT_ACTIONS.USER_LOGIN,
      resourceType: "user",
      resourceId: user.id,
      metadata: { role: user.role },
    });

    return ok({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    return handleRouteError(error);
  }
}
