import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clean, enforceRateLimit, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { normaliseEmail, validateEmail, verifyPassword } from "@/lib/password";
import { requireUser } from "@/lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Profile update. Changing the email address requires the current password. */
export async function POST(req: Request) {
  try {
    const session = await requireUser();
    enforceRateLimit(req, `auth:profile:${session.user.id}`, { limit: 10, windowMs: 15 * 60_000 });

    const body = await readJson<{ name?: unknown; email?: unknown; currentPassword?: unknown }>(req);
    const name = clean(body.name);
    const email = normaliseEmail(clean(body.email));
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";

    if (name.length < 2 || name.length > 120) throw new HttpError("Enter your name (2–120 characters).");

    const rows = await db.select().from(users).where(eq(users.id, session.user.id)).limit(1);
    const user = rows[0];
    if (!user) throw new HttpError("Account not found.", 404);

    const patch: Partial<typeof users.$inferInsert> = { name, updatedAt: new Date() };

    if (email !== user.email) {
      const emailError = validateEmail(email);
      if (emailError) throw new HttpError(emailError);
      if (!currentPassword) throw new HttpError("Enter your current password to change your email address.");
      if (!(await verifyPassword(currentPassword, user.passwordHash))) {
        throw new HttpError("That password is not correct.", 401, "invalid_credentials");
      }
      const taken = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (taken.length > 0 && taken[0].id !== user.id) {
        throw new HttpError("That email address is already in use.", 409, "email_taken");
      }
      patch.email = email;
    }

    await db.update(users).set(patch).where(eq(users.id, user.id));

    await recordAudit({
      userId: user.id,
      action: AUDIT_ACTIONS.PROFILE_UPDATED,
      resourceType: "user",
      resourceId: user.id,
      metadata: { emailChanged: Boolean(patch.email) },
    });

    return ok({ user: { id: user.id, name: patch.name ?? name, email: patch.email ?? user.email, role: user.role } });
  } catch (error) {
    return handleRouteError(error);
  }
}
