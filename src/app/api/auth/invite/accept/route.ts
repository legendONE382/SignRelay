import { createHash } from "crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { invitations, organizationMemberships, users } from "@/db/schema";
import { enforceRateLimit, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { newId } from "@/lib/ids";
import { hashPassword, normaliseEmail, validateEmail, validatePassword } from "@/lib/password";
import { createSession, setSessionCookie } from "@/lib/auth";
import { getDefaultOrganization } from "@/lib/data";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Redeem an invitation. The token is stored only as a SHA-256 hash, is single
 * use, expires, and is bound to the workspace that issued it.
 */
export async function POST(req: Request) {
  try {
    enforceRateLimit(req, "auth:invite-accept", { limit: 10, windowMs: 15 * 60_000 });

    const body = await readJson<{ token?: unknown; name?: unknown; password?: unknown }>(req);
    const token = cleanish(body.token);
    const name = cleanish(body.name);
    const password = typeof body.password === "string" ? body.password : "";

    if (token.length < 10) throw new HttpError("This invitation link is not valid.");
    if (name.length < 2 || name.length > 120) throw new HttpError("Enter your name (2–120 characters).");
    const policyError = validatePassword(password);
    if (policyError) throw new HttpError(policyError);

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const rows = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.tokenHash, tokenHash),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .limit(1);

    const invitation = rows[0];
    if (!invitation) {
      throw new HttpError(
        "This invitation has expired, been used, or was revoked. Ask for a new link.",
        410,
        "invitation_invalid",
      );
    }

    const email = normaliseEmail(invitation.email);
    const emailError = validateEmail(email);
    if (emailError) throw new HttpError(emailError);

    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    let userId: string;

    if (existing[0]) {
      userId = existing[0].id;
      await db
        .update(users)
        .set({ name, passwordHash: await hashPassword(password), status: "active", updatedAt: new Date() })
        .where(eq(users.id, userId));
    } else {
      userId = newId("usr");
      await db.insert(users).values({
        id: userId,
        name,
        email,
        passwordHash: await hashPassword(password),
        // Staff role comes from the invitation, never from the client.
        role: invitation.role === "admin" ? "admin" : "agent",
        status: "active",
      });
    }

    const existingMembership = await db
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, invitation.organizationId),
          eq(organizationMemberships.userId, userId),
        ),
      )
      .limit(1);

    if (existingMembership[0]) {
      await db
        .update(organizationMemberships)
        .set({ role: invitation.role, status: "active", updatedAt: new Date() })
        .where(eq(organizationMemberships.id, existingMembership[0].id));
    } else {
      await db.insert(organizationMemberships).values({
        id: newId("mem"),
        organizationId: invitation.organizationId,
        userId,
        role: invitation.role,
        status: "active",
        invitedBy: invitation.invitedBy,
      });
    }

    await db
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(eq(invitations.id, invitation.id));

    const { token: sessionToken, csrfToken } = await createSession(userId, {
      userAgent: req.headers.get("user-agent"),
    });
    await setSessionCookie(sessionToken, csrfToken);

    await recordAudit({
      userId,
      organizationId: invitation.organizationId,
      action: AUDIT_ACTIONS.INVITATION_ACCEPTED,
      resourceType: "invitation",
      resourceId: invitation.id,
      metadata: { role: invitation.role },
    });

    const organization = await getDefaultOrganization();
    return ok({
      user: { id: userId, name, email, role: existing[0]?.role ?? (invitation.role === "admin" ? "admin" : "agent") },
      organization: organization?.name ?? null,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

function cleanish(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
