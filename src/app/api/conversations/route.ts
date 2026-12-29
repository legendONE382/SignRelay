import { db } from "@/db";
import { conversations } from "@/db/schema";
import {
  assertSameOrigin,
  clean,
  enforceRateLimit,
  handleRouteError,
  HttpError,
  ok,
  readJson,
} from "@/lib/http";
import { newId } from "@/lib/ids";
import { requireUser } from "@/lib/auth";
import { getDefaultOrganization } from "@/lib/data";
import { ISSUE_CATEGORIES, type IssueCategory } from "@/db/schema";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

type CreateBody = {
  subject?: unknown;
  issueCategory?: unknown;
  orderReference?: unknown;
  description?: unknown;
  preferredContact?: unknown;
};

/**
 * Creates a support request for the signed-in customer.
 *
 * Identity fields are taken from the authenticated profile, never from the
 * request body — a client cannot open a conversation as someone else.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `conv:create:${session.user.id}`, { limit: 20, windowMs: 60 * 60_000 });

    if (session.user.role !== "customer" && session.user.role !== "admin") {
      // Staff accounts exist to serve customers; they do not open requests here.
      if (session.user.role === "agent") {
        throw new HttpError("Agent accounts cannot open support requests.", 403, "forbidden");
      }
    }

    const body = await readJson<CreateBody>(req);
    const subject = clean(body.subject);
    const issueCategory = clean(body.issueCategory) as IssueCategory;
    const orderReference = clean(body.orderReference);
    const description = clean(body.description);
    const preferredContact = clean(body.preferredContact) || "video";

    if (subject.length < 4 || subject.length > 160) {
      throw new HttpError("Add a short summary of at least 4 characters.");
    }
    if (!(ISSUE_CATEGORIES as readonly string[]).includes(issueCategory)) {
      throw new HttpError("Choose an issue category.");
    }
    if (orderReference.length > 60) throw new HttpError("Order reference must be 60 characters or fewer.");
    if (description.length > 2000) throw new HttpError("The description must be 2000 characters or fewer.");
    if (!["video", "text", "either"].includes(preferredContact)) {
      throw new HttpError("Choose a preferred way of continuing the conversation.");
    }

    const organization = await getDefaultOrganization();
    if (!organization) {
      throw new HttpError(
        "No workspace is configured yet. Run `npm run db:seed` before taking requests.",
        503,
        "workspace_missing",
      );
    }

    const id = newId("conv");
    await db.insert(conversations).values({
      id,
      organizationId: organization.id,
      customerId: session.user.id,
      customerName: session.user.name,
      customerEmail: session.user.email,
      orderReference: orderReference || null,
      issueCategory,
      subject,
      description: description || null,
      preferredContact,
      status: "waiting_for_agent",
      priority: "normal",
      videoSharingConsent: false,
      source: "live",
    });

    await recordAudit({
      userId: session.user.id,
      organizationId: organization.id,
      action: AUDIT_ACTIONS.CONVERSATION_CREATED,
      resourceType: "conversation",
      resourceId: id,
      metadata: { issueCategory, preferredContact },
    });

    return ok({ id, organization: organization.name }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
