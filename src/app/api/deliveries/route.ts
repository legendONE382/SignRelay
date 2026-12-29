import { requireUser } from "@/lib/auth";
import { db } from "@/db";
import { outboundDeliveries, messages, conversations } from "@/db/schema";
import { and, eq } from "drizzle-orm";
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
import {
  buildMailtoUrl,
  buildWhatsAppUrl,
  generateProfessionalMessage,
  validateEmail,
  validateWhatsAppNumber,
} from "@/lib/delivery";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { getConversationForUser } from "@/lib/data";

export const dynamic = "force-dynamic";

type CreateBody = {
  messageId?: unknown;
  channel?: unknown;
  recipient?: unknown;
  subject?: unknown;
  referenceNumber?: unknown;
  draft?: unknown;
};

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `delivery:create:${session.user.id}`, { limit: 60, windowMs: 60_000 });

    const body = await readJson<CreateBody>(req);
    const channel = clean(body.channel);
    if (channel !== "email" && channel !== "whatsapp") {
      throw new HttpError("Choose Email or WhatsApp.");
    }
    const recipient = clean(body.recipient);
    if (!recipient) throw new HttpError("Enter the business's contact details.");

    const messageId = typeof body.messageId === "string" ? body.messageId : null;
    let approvedText = "";
    let conversationId: string | null = null;
    if (messageId) {
      const rows = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
      const message = rows[0];
      if (!message) throw new HttpError("Message not found.", 404, "not_found");
      if (message.senderRole !== "customer") throw new HttpError("Not your message.", 403, "forbidden");
      const conversation = await getConversationForUser(message.conversationId, session.user.id);
      if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");
      approvedText = (message.approvedText ?? message.messageText ?? "").trim();
      conversationId = message.conversationId;
      if (!approvedText) throw new HttpError("Approve your message before sending it.");
    } else {
      approvedText = clean(body.draft ?? "");
      if (!approvedText) throw new HttpError("The approved message cannot be empty.");
    }

    const subject = clean(body.subject);
    const referenceNumber = clean(body.referenceNumber);
    const draftOverride = typeof body.draft === "string" ? body.draft.trim() : "";
    const draft =
      draftOverride ||
      generateProfessionalMessage({
        approvedText,
        referenceNumber: referenceNumber || undefined,
        channel: channel as "email" | "whatsapp",
      });

    let normalizedRecipient = recipient;
    let handoffUrl = "";
    if (channel === "whatsapp") {
      const v = validateWhatsAppNumber(recipient);
      if (!v.ok) throw new HttpError(v.error ?? "Invalid WhatsApp number.");
      normalizedRecipient = v.normalized;
      handoffUrl = buildWhatsAppUrl(normalizedRecipient, draft);
    } else {
      if (!validateEmail(recipient)) throw new HttpError("Enter a valid email address.");
      const finalSubject = subject || "Customer support request";
      handoffUrl = buildMailtoUrl(recipient, finalSubject, draft);
    }

    const id = newId("odl");
    await db.insert(outboundDeliveries).values({
      id,
      userId: session.user.id,
      messageId,
      conversationId,
      channel,
      approvedText,
      draft,
      subject: channel === "email" ? subject || "Customer support request" : null,
      referenceNumber: referenceNumber || null,
      recipient,
      normalizedRecipient,
      handoffUrl,
      status: "draft_prepared",
    });

    await recordAudit({
      userId: session.user.id,
      organizationId: conversationId ? (await getConversationForUser(conversationId, session.user.id))?.organizationId ?? null : null,
      action: "delivery.draft_prepared",
      resourceType: "outbound_delivery",
      resourceId: id,
      metadata: { channel, recipient: normalizedRecipient },
    });

    return ok({
      deliveryId: id,
      channel,
      recipient: normalizedRecipient,
      draft,
      subject: channel === "email" ? subject || "Customer support request" : null,
      handoffUrl,
      status: "draft_prepared",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET(req: Request) {
  try {
    const session = await requireUser();
    const rows = await db
      .select()
      .from(outboundDeliveries)
      .where(eq(outboundDeliveries.userId, session.user.id))
      .orderBy(outboundDeliveries.createdAt);
    return ok({ deliveries: rows.reverse() });
  } catch (error) {
    return handleRouteError(error);
  }
}