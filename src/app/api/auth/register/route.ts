import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizationMemberships, users } from "@/db/schema";
import { clean, enforceRateLimit, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { newId } from "@/lib/ids";
import { normaliseEmail, hashPassword, validateEmail, validatePassword } from "@/lib/password";
import { createSession, setSessionCookie } from "@/lib/auth";
import { getDefaultOrganization } from "@/lib/data";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Customer self-registration.
 *
 * The `role` field is deliberately not accepted from the client — a caller can
 * only ever become a `customer`. Staff accounts are provisioned through
 * administrator invitations (`POST /api/auth/invite`).
 */
export async function POST(req: Request) {
  try {
    enforceRateLimit(req, "auth:register", { limit: 5, windowMs: 15 * 60_000 });

    const body = await readJson<{ name?: unknown; email?: unknown; password?: unknown }>(req);
    const name = clean(body.name);
    const email = normaliseEmail(clean(body.email));
    const password = typeof body.password === "string" ? body.password : "";

    if (name.length < 2 || name.length > 120) {
      throw new HttpError("Enter your name (2–120 characters).");
    }
    const emailError = validateEmail(email);
    if (emailError) throw new HttpError(emailError);
    const passwordError = validatePassword(password);
    if (passwordError) throw new HttpError(passwordError);

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      throw new HttpError("An account already exists for that email address.", 409, "email_taken");
    }

    const organization = await getDefaultOrganization();
    if (!organization) {
      throw new HttpError(
        "No workspace is configured. Run the database seed before enabling registration.",
        503,
        "workspace_missing",
      );
    }

    const userId = newId("usr");
    await db.insert(users).values({
      id: userId,
      name,
      email,
      passwordHash: await hashPassword(password),
      role: "customer",
      status: "active",
    });

    // Associate the customer with the workspace they are writing to.
    await db.insert(organizationMemberships).values({
      id: newId("mem"),
      organizationId: organization.id,
      userId,
      role: "customer",
      status: "active",
    });

    const { token, csrfToken } = await createSession(userId, {
      userAgent: req.headers.get("user-agent"),
    });
    await setSessionCookie(token, csrfToken);

    await recordAudit({
      userId,
      organizationId: organization.id,
      action: AUDIT_ACTIONS.USER_REGISTERED,
      resourceType: "user",
      resourceId: userId,
      metadata: { role: "customer" },
    });

    return ok({ user: { id: userId, name, email, role: "customer" }, organization: organization.name }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
