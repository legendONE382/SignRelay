import { requireUser } from "@/lib/auth";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import {
  assertSameOrigin,
  enforceRateLimit,
  handleRouteError,
  HttpError,
  ok,
} from "@/lib/http";
import { getConversationForUser, updateConversation } from "@/lib/data";
import { createNotification, listAgents } from "@/lib/data";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Optional delivery to the integrated SignRelay inbox — for businesses that use
 * SignRelay. An approved message is NOT delivered to any inbox until this is
 * called; the default customer flow sends through the customer's own Email or
 * WhatsApp application.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `inbox:deliver:${session.user.id}`, { limit: 60, windowMs: 60_000 });

    const { id } = await ctx.params;
    const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    const message = rows[0];
    if (!message) throw new HttpError("Message not found.", 404, "not_found");
    if (message.senderRole !== "customer") throw new HttpError("Not your message.", 403, "forbidden");

    const conversation = await getConversationForUser(message.conversationId, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");
    if (message.status !== "approved") {
      throw new HttpError("Only approved messages can be delivered to an inbox.", 409, "not_approved");
    }

    await db
      .update(messages)
      .set({ status: "sent", updatedAt: new Date() })
      .where(eq(messages.id, id));

    await updateConversation(conversation.id, { status: "waiting_for_agent" });

    try {
      const agents = await listAgents(conversation.organizationId);
      await Promise.all(
        agents.map((agent) =>
          createNotification({
            userId: agent.id,
            organizationId: conversation.organizationId,
            conversationId: conversation.id,
            type: "new_customer_message",
            title: `New message · ${conversation.subject}`,
            body: (message.approvedText ?? "").slice(0, 160),
          }),
        ),
      );
    } catch {
      /* notifications must never block a delivery */
    }

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.MESSAGE_SENT,
      resourceType: "message",
      resourceId: id,
      metadata: { type: "inbox", source: "customer_opt_in" },
    });

    return ok({ messageId: id, delivered: "inbox", status: "sent" });
  } catch (error) {
    return handleRouteError(error);
  }
}