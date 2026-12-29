import { requireMembership } from "@/lib/auth";
import { and, eq, isNull, gt } from "drizzle-orm";
import { db } from "@/db";
import { invitations, organizationMemberships, users } from "@/db/schema";
import { clean, enforceRateLimit, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { newId } from "@/lib/ids";
import { normaliseEmail, validateEmail } from "@/lib/password";
import { getDefaultOrganization } from "@/lib/data";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { createHash, randomBytes } from "crypto";

export const dynamic = "force-dynamic";

const INVITE_TTL_HOURS = 72;
const STAFF_ROLES = ["agent", "viewer", "admin"];

async function resolveOrganizationId(): Promise<string> {
  const organization = await getDefaultOrganization();
  if (!organization) throw new HttpError("No workspace is configured.", 503, "workspace_missing");
  return organization.id;
}

/**
 * Administrator-controlled staff provisioning.
 *
 * There is no self-service path to an agent or admin account: an administrator
 * of the workspace mints a single-use invitation token. No email provider is
 * configured in this deployment, so the link is returned to the administrator
 * to pass on through their own channel — SignRelay does not pretend to send
 * mail it cannot send.
 */
export async function POST(req: Request) {
  try {
    const organizationId = await resolveOrganizationId();
    const { session, membership } = await requireMembership(organizationId, ["owner", "admin"]);
    enforceRateLimit(req, `invite:${session.user.id}`, { limit: 20, windowMs: 60 * 60_000 });

    const body = await readJson<{ email?: unknown; role?: unknown }>(req);
    const email = normaliseEmail(clean(body.email));
    const role = clean(body.role) || "agent";

    const emailError = validateEmail(email);
    if (emailError) throw new HttpError(emailError);
    if (!STAFF_ROLES.includes(role)) {
      throw new HttpError("Role must be agent, viewer or admin.");
    }
    // Only an owner may mint other administrators.
    if (role === "admin" && membership.role !== "owner") {
      throw new HttpError("Only a workspace owner can invite administrators.", 403, "forbidden");
    }

    const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingUser[0]) {
      const alreadyMember = await db
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, organizationId),
            eq(organizationMemberships.userId, existingUser[0].id),
          ),
        )
        .limit(1);
      if (alreadyMember[0]) throw new HttpError("That person is already in this workspace.", 409, "already_member");
    }

    const token = randomBytes(24).toString("base64url");
    const invitationId = newId("inv");
    await db.insert(invitations).values({
      id: invitationId,
      organizationId,
      email,
      role,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      invitedBy: session.user.id,
      expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600_000),
    });

    await recordAudit({
      userId: session.user.id,
      organizationId,
      action: AUDIT_ACTIONS.AGENT_INVITED,
      resourceType: "invitation",
      resourceId: invitationId,
      metadata: { email, role },
    });

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    return ok(
      {
        invitation: {
          id: invitationId,
          email,
          role,
          expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600_000).toISOString(),
        },
        // Returned once, never stored in plaintext. No email is sent.
        inviteUrl: `${appUrl}/invite/${token}`,
        note: "No email provider is configured — share this single-use link with the invitee yourself.",
      },
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET() {
  try {
    const organizationId = await resolveOrganizationId();
    await requireMembership(organizationId, ["owner", "admin"]);

    const rows = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.organizationId, organizationId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      );

    return ok({
      invitations: rows.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        expiresAt: i.expiresAt.toISOString(),
        createdAt: i.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const organizationId = await resolveOrganizationId();
    const { session } = await requireMembership(organizationId, ["owner", "admin"]);
    const body = await readJson<{ id?: unknown }>(req);
    const id = clean(body.id);
    if (!id) throw new HttpError("Missing invitation id.");

    await db
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.id, id), eq(invitations.organizationId, organizationId)));

    await recordAudit({
      userId: session.user.id,
      organizationId,
      action: "invitation.revoked",
      resourceType: "invitation",
      resourceId: id,
    });

    return ok({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}

